"""Focused real-browser E2E checks invoked from tests/web_smoke.py."""

from __future__ import annotations

import time
from typing import Any


DIRECT_TOUCH_INIT_SCRIPT = """(() => {
window.__directInputEvents = [];
window.__directInputOpen = false;
RTCPeerConnection.prototype.createOffer = () => new Promise(() => {});
const origCreateDC = RTCPeerConnection.prototype.createDataChannel;
RTCPeerConnection.prototype.createDataChannel = function (label, opts) {
  if (label === 'input') {
    window.__directInputOpen = true;
    return (window.__directInputCh = {
      label,
      readyState: 'open',
      bufferedAmount: 0,
      bufferedAmountLowThreshold: 0,
      addEventListener() {},
      removeEventListener() {},
      close() {},
      send(data) {
        const u8 = data instanceof Uint8Array
          ? data
          : ArrayBuffer.isView(data)
            ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
            : data instanceof ArrayBuffer
              ? new Uint8Array(data)
              : null;
        if (u8 && u8.length >= 1 && (u8[0] === 1 || u8[0] === 2 || u8[0] === 3 || u8[0] === 4)) {
          window.__directInputEvents.push({ op: u8[0], button: u8.length >= 3 ? u8[2] : 0 });
        }
      },
    });
  }
  return origCreateDC.call(this, label, opts);
};
})()"""


def run_display_panel_scroll_check(
    cdp: Any,
    session_id: str,
    status_state: dict[str, Any],
    wait_until: Any,
) -> None:
    """Verify opening Display & resolution and window focus preserve 1:1 scroll."""
    prev_status = dict(status_state)
    display_id = "scroll-1"
    base_display = {
        "id": display_id,
        "name": "Studio Display",
        "width": 2560,
        "height": 1440,
        "pixelWidth": 2560,
        "pixelHeight": 1440,
        "isMain": True,
        "isVirtual": False,
        "canRestore": False,
    }
    status_state.clear()
    status_state.update({
        "name": "smoke-host",
        "platform": "darwin",
        "codecs": ["H264"],
        "screenRecording": True,
        "accessibility": True,
        "virtualDisplays": True,
        "displayModes": True,
        "sameDevice": False,
        "displays": [dict(base_display)],
        "language": "en",
        "update": None,
    })
    cdp.evaluate(
        """(async () => {
          localStorage.setItem('tailremote.display.scroll-1', JSON.stringify({
            codec: 'auto', bitrate: 12000000, fps: 60, view: 'actual',
          }));
          window.__scrollCheckStatusDone = 0;
          window.__scrollCheckOrigFetch = window.fetch;
          window.fetch = (...args) => {
            const url = typeof args[0] === 'string' ? args[0] : args[0]?.url || '';
            const pending = window.__scrollCheckOrigFetch.apply(window, args);
            if (!url.includes('/api/status')) return pending;
            return pending.then((res) => {
              const origText = res.text.bind(res);
              res.text = () => origText().then((data) => {
                queueMicrotask(() => setTimeout(() => { window.__scrollCheckStatusDone += 1; }, 0));
                return data;
              });
              return res;
            });
          };
          const canvas = document.createElement('canvas');
          canvas.width = 2560;
          canvas.height = 1440;
          canvas.getContext('2d').fillRect(0, 0, 2560, 1440);
          const stream = canvas.captureStream(5);
          window.__scrollCheckStream = stream;
          document.getElementById('reconnect').click();
        })()""",
        session_id,
    )
    try:
        wait_until(
            lambda: cdp.evaluate(f"location.pathname === '/display/{display_id}'", session_id),
            "Timed out loading scroll-1 display",
        )
        setup = cdp.evaluate(
            """(async () => {
              const video = document.getElementById('screen');
              const stage = document.getElementById('stage');
              video.srcObject = window.__scrollCheckStream;
              await video.play();
              video.dispatchEvent(new Event('resize'));
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
              stage.scrollTo(800, 450);
              return { x: Math.round(stage.scrollLeft), y: Math.round(stage.scrollTop) };
            })()""",
            session_id,
        )
        if setup != {"x": 800, "y": 450}:
            raise RuntimeError(f"Failed to establish initial 1:1 scroll position: {setup!r}")

        before_open = cdp.evaluate("window.__scrollCheckStatusDone", session_id)
        cdp.evaluate("document.getElementById('displayButton').click()", session_id)
        wait_until(
            lambda: cdp.evaluate(
                f"document.getElementById('panel').open && window.__scrollCheckStatusDone >= {before_open + 2}",
                session_id,
            ),
            "Timed out waiting for Display & resolution status refreshes",
        )
        after_open = cdp.evaluate(
            "({ x: Math.round(document.getElementById('stage').scrollLeft), y: Math.round(document.getElementById('stage').scrollTop) })",
            session_id,
        )
        if after_open != {"x": 800, "y": 450}:
            raise RuntimeError(f"Opening Display & resolution reset scroll: {after_open!r}")

        # Focus refresh with unchanged status must preserve scroll
        before_focus = cdp.evaluate("window.__scrollCheckStatusDone", session_id)
        cdp.evaluate("window.dispatchEvent(new Event('focus'))", session_id)
        wait_until(
            lambda: cdp.evaluate(f"window.__scrollCheckStatusDone > {before_focus}", session_id),
            "Timed out waiting for focus status refresh",
        )
        after_focus = cdp.evaluate(
            "({ x: Math.round(document.getElementById('stage').scrollLeft), y: Math.round(document.getElementById('stage').scrollTop) })",
            session_id,
        )
        if after_focus != {"x": 800, "y": 450}:
            raise RuntimeError(f"Window focus reset scroll on unchanged status: {after_focus!r}")

        # Metadata-only change (canRestore) must still preserve scroll
        meta_display = dict(base_display, canRestore=True)
        status_state["displays"] = [meta_display]
        before_meta = cdp.evaluate("window.__scrollCheckStatusDone", session_id)
        cdp.evaluate("window.dispatchEvent(new Event('focus'))", session_id)
        wait_until(
            lambda: cdp.evaluate(f"window.__scrollCheckStatusDone > {before_meta}", session_id),
            "Timed out waiting for metadata-only focus refresh",
        )
        after_meta = cdp.evaluate(
            "({ x: Math.round(document.getElementById('stage').scrollLeft), y: Math.round(document.getElementById('stage').scrollTop) })",
            session_id,
        )
        if after_meta != {"x": 800, "y": 450}:
            raise RuntimeError(f"Metadata-only refresh reset scroll: {after_meta!r}")

        # Real backing-scale / geometry change must reapply layout and reset scroll to (0, 0)
        scaled_display = dict(meta_display, pixelWidth=5120, pixelHeight=2880)
        status_state["displays"] = [scaled_display]
        before_scale = cdp.evaluate("window.__scrollCheckStatusDone", session_id)
        cdp.evaluate("window.dispatchEvent(new Event('focus'))", session_id)
        wait_until(
            lambda: cdp.evaluate(
                f"window.__scrollCheckStatusDone > {before_scale} && Math.round(document.getElementById('stage').scrollLeft) === 0 && Math.round(document.getElementById('stage').scrollTop) === 0",
                session_id,
            ),
            "Expected backing-scale change to reapply layout and reset scroll to (0, 0)",
        )
    finally:
        status_state.clear()
        status_state.update(prev_status)
        cdp.evaluate(
            """(() => {
              document.getElementById('panel')?.close?.();
              if (window.__scrollCheckOrigFetch) {
                window.fetch = window.__scrollCheckOrigFetch;
                delete window.__scrollCheckOrigFetch;
              }
              if (window.__scrollCheckStream) {
                for (const t of window.__scrollCheckStream.getTracks()) t.stop();
                delete window.__scrollCheckStream;
              }
              localStorage.removeItem('tailremote.display.scroll-1');
            })()""",
            session_id,
        )


def run_touch_cursor_pulse_check(
    cdp: Any,
    base_url: str,
    status_state: dict[str, Any],
    wait_until: Any,
) -> None:
    """Verify trackpad tap pulse restores cursor scale to 1 and holds stay pressed."""
    prev_status = dict(status_state)
    status_state.clear()
    status_state.update({
        "name": "smoke-host",
        "platform": "darwin",
        "codecs": ["H264"],
        "screenRecording": True,
        "accessibility": True,
        "virtualDisplays": True,
        "sameDevice": False,
        "displays": [
            {
                "id": "touch-1",
                "name": "Main",
                "width": 1920,
                "height": 1080,
                "pixelWidth": 1920,
                "pixelHeight": 1080,
                "isMain": True,
                "isVirtual": False,
                "canRestore": False,
            }
        ],
        "language": "en",
        "update": None,
    })
    target_id = cdp.call("Target.createTarget", {"url": "about:blank"})["targetId"]
    touch_sid = cdp.call("Target.attachToTarget", {"targetId": target_id, "flatten": True})["sessionId"]
    try:
        cdp.call("Target.activateTarget", {"targetId": target_id})
        cdp.call("Page.enable", session_id=touch_sid)
        cdp.call("Runtime.enable", session_id=touch_sid)
        cdp.call(
            "Emulation.setDeviceMetricsOverride",
            {
                "width": 400,
                "height": 800,
                "deviceScaleFactor": 2,
                "mobile": True,
            },
            session_id=touch_sid,
        )
        cdp.call(
            "Emulation.setTouchEmulationEnabled",
            {"enabled": True, "maxTouchPoints": 5},
            session_id=touch_sid,
        )
        cdp.call(
            "Page.addScriptToEvaluateOnNewDocument",
            {
                "source": """(() => {
                  window.__touchBtnEvents = [];
                  RTCPeerConnection.prototype.createOffer = () => new Promise(() => {});
                  const origCreateDC = RTCPeerConnection.prototype.createDataChannel;
                  RTCPeerConnection.prototype.createDataChannel = function (label, opts) {
                    if (label === 'input') {
                      return window.__touchChannel = {
                        label,
                        readyState: 'open',
                        bufferedAmount: 0,
                        bufferedAmountLowThreshold: 0,
                        addEventListener() {},
                        removeEventListener() {},
                        close() {},
                        send(data) {
                          const u8 = data instanceof Uint8Array
                            ? data
                            : ArrayBuffer.isView(data)
                              ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
                              : data instanceof ArrayBuffer
                                ? new Uint8Array(data)
                                : null;
                          if (u8 && u8.length >= 3 && (u8[0] === 2 || u8[0] === 3)) {
                            window.__touchBtnEvents.push({ op: u8[0], button: u8[2] });
                          }
                        },
                      };
                    }
                    return origCreateDC.call(this, label, opts);
                  };
                })()""",
            },
            session_id=touch_sid,
        )
        cdp.call("Page.navigate", {"url": f"{base_url}/display/touch-1"}, session_id=touch_sid)
        wait_until(
            lambda: cdp.evaluate("!!window.__touchChannel && !!document.getElementById('touchCursor')", touch_sid),
            "Timed out loading touch-1 in mobile emulator",
        )
        cdp.evaluate(
            """(async () => {
              const canvas = document.createElement('canvas');
              canvas.width = 1920;
              canvas.height = 1080;
              canvas.getContext('2d').fillRect(0, 0, 1920, 1080);
              const video = document.getElementById('screen');
              video.srcObject = canvas.captureStream(5);
              await video.play();
              video.dispatchEvent(new Event('resize'));
            })()""",
            touch_sid,
        )
        wait_until(
            lambda: cdp.evaluate("!document.getElementById('touchCursor').hidden", touch_sid),
            "Timed out waiting for touchCursor to become visible",
        )

        def cursor_art(shape: str) -> str:
            return cdp.evaluate(
                """(async shape => {
                  const bytes = new TextEncoder().encode(shape);
                  await window.__touchChannel.onmessage({data: new Uint8Array([0x11, bytes.length, ...bytes])});
                  if (document.getElementById('stage').style.cursor !== shape) throw Error(shape);
                  const el = document.getElementById('touchCursor');
                  const style = getComputedStyle(el);
                  return [el.querySelector('svg').innerHTML, style.getPropertyValue('--cx'),
                          style.getPropertyValue('--cy')].join('|');
                })('%s')""" % shape,
                touch_sid,
            )

        horizontal = cursor_art('ew-resize')
        vertical = cursor_art('ns-resize')
        if horizontal == vertical or cursor_art('col-resize') != horizontal or cursor_art('row-resize') != vertical:
            raise RuntimeError("Touch resize cursor artwork or hotspot mismatch")
        cursor_art('default')

        def cursor_state() -> dict[str, Any]:
            return cdp.evaluate(
                """(() => {
                  const el = document.getElementById('touchCursor');
                  const svg = el.querySelector('svg');
                  const rawScale = getComputedStyle(svg).scale;
                  const scale = rawScale === 'none' ? 1 : Number(rawScale);
                  return {
                    pressed: el.classList.contains('pressed'),
                    scale,
                    pulses: window.__touchPressedPulses || 0,
                  };
                })()""",
                touch_sid,
            )

        def touch_tap(x: int, y: int, hold_s: float = 0.02) -> None:
            cdp.call(
                "Input.dispatchTouchEvent",
                {"type": "touchStart", "touchPoints": [{"x": x, "y": y, "id": 1}]},
                session_id=touch_sid,
            )
            time.sleep(hold_s)
            cdp.call(
                "Input.dispatchTouchEvent",
                {"type": "touchEnd", "touchPoints": []},
                session_id=touch_sid,
            )

        cdp.evaluate(
            """(() => {
              const el = document.getElementById('touchCursor');
              window.__touchPressedPulses = 0;
              let wasPressed = el.classList.contains('pressed');
              new MutationObserver(() => {
                const isPressed = el.classList.contains('pressed');
                if (isPressed && !wasPressed) window.__touchPressedPulses += 1;
                wasPressed = isPressed;
              }).observe(el, { attributes: true, attributeFilter: ['class'] });
            })()""",
            touch_sid,
        )

        initial = cursor_state()
        if initial["pressed"] or abs(initial["scale"] - 1.0) > 0.01:
            raise RuntimeError(f"Expected initial cursor scale 1, got {initial!r}")

        # Tap 1: pulses pressed (observed in-page) and restores to scale 1 after pulse + transition
        before_tap1 = cursor_state()["pulses"]
        touch_tap(200, 400)
        wait_until(
            lambda: (s := cursor_state())["pulses"] > before_tap1
            and not s["pressed"]
            and abs(s["scale"] - 1.0) < 0.01,
            "Cursor did not pulse and restore to scale 1 after first trackpad tap",
            timeout=2.0,
        )

        # Tap 2: pulses again (observed in-page) and restores to scale 1
        before_tap2 = cursor_state()["pulses"]
        touch_tap(200, 400)
        wait_until(
            lambda: (s := cursor_state())["pulses"] > before_tap2
            and not s["pressed"]
            and abs(s["scale"] - 1.0) < 0.01,
            "Cursor did not pulse and restore to scale 1 after second trackpad tap",
            timeout=2.0,
        )

        # Long-press hold (> 480ms): stays pressed past pulse expiry, restores on release
        cdp.call(
            "Input.dispatchTouchEvent",
            {"type": "touchStart", "touchPoints": [{"x": 200, "y": 400, "id": 1}]},
            session_id=touch_sid,
        )
        wait_until(
            lambda: (s := cursor_state())["pressed"] and abs(s["scale"] - 0.86) <= 0.02,
            "Long-press hold did not enter and hold pressed scale 0.86",
            timeout=1.5,
        )
        time.sleep(0.15)
        held = cursor_state()
        if not held["pressed"] or abs(held["scale"] - 0.86) > 0.02:
            raise RuntimeError(f"Held cursor did not stay shrunken at 0.86: {held!r}")
        cdp.call(
            "Input.dispatchTouchEvent",
            {"type": "touchEnd", "touchPoints": []},
            session_id=touch_sid,
        )
        wait_until(
            lambda: (s := cursor_state()) and not s["pressed"] and abs(s["scale"] - 1.0) < 0.01,
            "Cursor did not restore after releasing long-press hold",
            timeout=2.0,
        )

        # Balanced mouse down (op=2) and up (op=3) events: 2 taps + 1 hold = 3 pairs
        events = cdp.evaluate("window.__touchBtnEvents", touch_sid)
        downs = [e for e in events if e["op"] == 2]
        ups = [e for e in events if e["op"] == 3]
        if len(downs) != 3 or len(ups) != 3:
            raise RuntimeError(f"Expected 3 balanced down/up pairs, got {events!r}")
    finally:
        status_state.clear()
        status_state.update(prev_status)
        try:
            cdp.call("Target.closeTarget", {"targetId": target_id})
        except Exception:
            pass


def run_direct_touch_pan_and_drag_check(
    cdp: Any,
    base_url: str,
    status_state: dict[str, Any],
    wait_until: Any,
) -> None:
    """Verify Direct mode 1-finger pan, quick tap, and long-press drag via real CDP touch."""
    prev_status = dict(status_state)
    status_state.clear()
    status_state.update(_desktop_status("touch-direct-1"))
    target_id = cdp.call("Target.createTarget", {"url": "about:blank"})["targetId"]
    sid = cdp.call("Target.attachToTarget", {"targetId": target_id, "flatten": True})["sessionId"]
    try:
        cdp.call("Target.activateTarget", {"targetId": target_id})
        cdp.call("Page.enable", session_id=sid)
        cdp.call("Runtime.enable", session_id=sid)
        cdp.call(
            "Emulation.setDeviceMetricsOverride",
            {"width": 400, "height": 800, "deviceScaleFactor": 2, "mobile": True},
            session_id=sid,
        )
        cdp.call(
            "Emulation.setTouchEmulationEnabled",
            {"enabled": True, "maxTouchPoints": 5},
            session_id=sid,
        )
        cdp.call(
            "Page.addScriptToEvaluateOnNewDocument",
            {
                "source": """(() => {
                  window.__directInputEvents = [];
                  window.__directInputOpen = false;
                  RTCPeerConnection.prototype.createOffer = () => new Promise(() => {});
                  const origCreateDC = RTCPeerConnection.prototype.createDataChannel;
                  RTCPeerConnection.prototype.createDataChannel = function (label, opts) {
                    if (label === 'input') {
                      window.__directInputOpen = true;
                      return (window.__directInputCh = {
                        label,
                        readyState: 'open',
                        bufferedAmount: 0,
                        bufferedAmountLowThreshold: 0,
                        addEventListener() {},
                        removeEventListener() {},
                        close() {},
                        send(data) {
                          const u8 = data instanceof Uint8Array
                            ? data
                            : ArrayBuffer.isView(data)
                              ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
                              : data instanceof ArrayBuffer
                                ? new Uint8Array(data)
                                : null;
                          if (u8 && u8.length >= 1 && (u8[0] === 1 || u8[0] === 2 || u8[0] === 3 || u8[0] === 4)) {
                            window.__directInputEvents.push({ op: u8[0], button: u8.length >= 3 ? u8[2] : 0 });
                          }
                        },
                      });
                    }
                    return origCreateDC.call(this, label, opts);
                  };
                })()""",
            },
            session_id=sid,
        )
        cdp.call("Page.navigate", {"url": f"{base_url}/display/touch-direct-1"}, session_id=sid)
        wait_until(
            lambda: cdp.evaluate(
                "window.__directInputOpen === true && !!document.getElementById('mouseButton')",
                sid,
            ),
            "Timed out loading touch-direct-1 in mobile emulator",
        )
        cdp.evaluate(
            """(async () => {
              const canvas = document.createElement('canvas');
              canvas.width = 1920;
              canvas.height = 1080;
              canvas.getContext('2d').fillRect(0, 0, 1920, 1080);
              const video = document.getElementById('screen');
              video.srcObject = canvas.captureStream(5);
              await video.play();
              video.dispatchEvent(new Event('resize'));
            })()""",
            sid,
        )
        wait_until(
            lambda: cdp.evaluate("!document.getElementById('touchCursor').hidden", sid),
            "Timed out waiting for touchCursor before switching to Direct mode",
        )
        def touch(kind: str, pts: list[dict[str, int]]) -> None:
            cdp.call("Input.dispatchTouchEvent", {"type": kind, "touchPoints": pts}, session_id=sid)

        from .web_touch_checks import run_touch_click_checks
        run_touch_click_checks(cdp, sid, touch, "trackpad")
        cdp.evaluate("document.getElementById('mouseButton').click()", sid)
        wait_until(
            lambda: cdp.evaluate(
                "document.getElementById('mouseButton').getAttribute('aria-pressed') === 'false' && document.getElementById('touchCursor').hidden",
                sid,
            ),
            "Timed out switching mobile viewer to Direct mode",
        )

        def video_rect() -> dict[str, float]:
            return cdp.evaluate(
                "(() => { const r = document.getElementById('screen').getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; })()",
                sid,
            )

        run_touch_click_checks(cdp, sid, touch, "direct")
        base_rect = video_rect()
        touch("touchStart", [{"x": 140, "y": 400, "id": 1}])
        touch("touchMove", [{"x": 260, "y": 400, "id": 1}])
        touch("touchEnd", [])
        unzoomed_rect = video_rect()
        if abs(unzoomed_rect["left"] - base_rect["left"]) >= 1.0 or abs(unzoomed_rect["top"] - base_rect["top"]) >= 1.0:
            raise RuntimeError(f"1x view drifted on swipe: before={base_rect!r} after={unzoomed_rect!r}")
        cdp.evaluate("window.__directInputEvents = []", sid)
        # Pinch-zoom canvas to >= 1.8x using real 2-finger CDP touch events
        touch("touchStart", [{"x": 170, "y": 400, "id": 1}, {"x": 230, "y": 400, "id": 2}])
        for step in range(1, 7):
            dx = step * 15
            touch("touchMove", [{"x": 170 - dx, "y": 400, "id": 1}, {"x": 230 + dx, "y": 400, "id": 2}])
            time.sleep(0.01)
        touch("touchEnd", [])
        if cdp.evaluate("window.__directInputEvents.some(e => e.op === 2 || e.op === 3)", sid):
            raise RuntimeError("Pinch emitted a mouse button event")
        zoomed_rect = video_rect()
        if zoomed_rect["width"] < base_rect["width"] * 1.8:
            raise RuntimeError(f"Pinch zoom did not reach >= 1.8x: base={base_rect!r} zoomed={zoomed_rect!r}")

        # 1) 1-finger swipe without holding: pans canvas, sends 0 mouse down/move/up frames
        cdp.evaluate("window.__directInputEvents = []", sid)
        pan_before = video_rect()
        touch("touchStart", [{"x": 240, "y": 400, "id": 1}])
        for step in range(1, 6):
            touch("touchMove", [{"x": 240 - step * 20, "y": 400, "id": 1}])
            time.sleep(0.01)
        touch("touchEnd", [])
        pan_after = video_rect()
        pan_events = cdp.evaluate("window.__directInputEvents", sid)
        if abs(pan_after["left"] - pan_before["left"]) < 40:
            raise RuntimeError(f"1-finger swipe did not pan zoomed canvas: before={pan_before!r} after={pan_after!r}")
        if pan_events:
            raise RuntimeError(f"1-finger pan unexpectedly emitted mouse frames: {pan_events!r}")
        wait_until(
            lambda: video_rect()["left"] < pan_after["left"] - 10,
            "1-finger flick did not continue gliding with pan inertia",
            timeout=0.6,
        )
        # Catch-tap during fast inertia stops glide without emitting a remote click
        cdp.evaluate("window.__directInputEvents = []", sid)
        touch("touchStart", [{"x": 200, "y": 400, "id": 1}])
        time.sleep(0.02)
        touch("touchEnd", [])
        braked = video_rect()
        time.sleep(0.08)
        if abs(video_rect()["left"] - braked["left"]) >= 1.5 or cdp.evaluate("window.__directInputEvents", sid):
            raise RuntimeError(f"Catch-tap did not brake inertia cleanly: braked={braked!r} after={video_rect()!r}")
        # Fast drag followed by slow release (< 140 px/s) stops immediately with zero drift
        touch("touchStart", [{"x": 140, "y": 400, "id": 1}])
        for step in range(1, 5):
            touch("touchMove", [{"x": 140 + step * 24, "y": 400, "id": 1}])
            time.sleep(0.01)
        time.sleep(0.04)
        touch("touchMove", [{"x": 238, "y": 400, "id": 1}])
        touch("touchEnd", [])
        slow_end = video_rect()
        time.sleep(0.08)
        if abs(video_rect()["left"] - slow_end["left"]) >= 1.5:
            raise RuntimeError(f"Slow release drifted after fast drag: end={slow_end!r} after={video_rect()!r}")

        # 2) 1-finger quick tap (after settled): sends 1 balanced op=2 + op=3 pair
        cdp.evaluate("window.__directInputEvents = []", sid)
        touch("touchStart", [{"x": 200, "y": 400, "id": 1}])
        time.sleep(0.02)
        touch("touchEnd", [])
        wait_until(
            lambda: len(cdp.evaluate("window.__directInputEvents", sid)) >= 2,
            "Timed out waiting for direct quick-tap mouse frames",
            timeout=2.0,
        )
        tap_ops = [e["op"] for e in cdp.evaluate("window.__directInputEvents", sid) if e["op"] in (2, 3)]
        if tap_ops != [2, 3]:
            raise RuntimeError(f"Expected 1 balanced down/up pair on quick tap, got {tap_ops!r}")

        # 3) 1-finger long-press (~430ms) + drag: emits down -> move -> up without panning
        cdp.evaluate("window.__directInputEvents = []", sid)
        drag_before = video_rect()
        touch("touchStart", [{"x": 200, "y": 400, "id": 1}])
        time.sleep(.46)
        for step in range(1, 5):
            touch("touchMove", [{"x": 200 + step * 18, "y": 400 + step * 10, "id": 1}])
            time.sleep(0.02)
        touch("touchEnd", [])
        wait_until(
            lambda: any(e["op"] == 3 for e in cdp.evaluate("window.__directInputEvents", sid)),
            "Timed out waiting for op=3 up after touchEnd",
            timeout=1.0,
        )
        drag_after = video_rect()
        if abs(drag_after["left"] - drag_before["left"]) >= 1.0 or abs(drag_after["top"] - drag_before["top"]) >= 1.0:
            raise RuntimeError(f"Long-press drag unexpectedly panned canvas: before={drag_before!r} after={drag_after!r}")
        drag_ops = [e["op"] for e in cdp.evaluate("window.__directInputEvents", sid)]
        if 2 not in drag_ops or 3 not in drag_ops:
            raise RuntimeError(f"Long-press drag missing down/up frames: {drag_ops!r}")
        down_idx = drag_ops.index(2)
        up_idx = len(drag_ops) - 1 - drag_ops[::-1].index(3)
        if not (down_idx < up_idx and 1 in drag_ops[down_idx + 1 : up_idx]):
            raise RuntimeError(f"Expected op=2 -> op=1 -> op=3 sequence on long-press drag, got {drag_ops!r}")

        # 4) Top, bottom, and side overscroll clearance in zoomed Direct mode
        stage_bounds = cdp.evaluate(
            "(() => { const r = document.getElementById('stage').getBoundingClientRect(); return { left: r.left, top: r.top, bottom: r.bottom, right: r.right }; })()",
            sid,
        )
        for _ in range(3):
            cdp.call("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": 50, "y": 150, "id": 1}]}, session_id=sid)
            for step in range(1, 7):
                cdp.call("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": 50 + step * 50, "y": 150 + step * 50, "id": 1}]}, session_id=sid)
                time.sleep(0.01)
            cdp.call("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}, session_id=sid)
        top_pulled = video_rect()
        if top_pulled["top"] - stage_bounds["top"] < 40 or top_pulled["left"] - stage_bounds["left"] < 24:
            raise RuntimeError(f"Top/left overscroll did not clear edges: video={top_pulled!r} stage={stage_bounds!r}")

        cdp.call("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": 200, "y": 650, "id": 1}]}, session_id=sid)
        for step in range(1, 11):
            cdp.call("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": 200, "y": 650 - step * 50, "id": 1}]}, session_id=sid)
            time.sleep(0.01)
        cdp.call("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}, session_id=sid)
        bottom_pulled = video_rect()
        if (bottom_pulled["top"] + bottom_pulled["height"]) > stage_bounds["bottom"] - 50:
            raise RuntimeError(f"Bottom overscroll did not clear dock (<= stageBottom - 50px): video={bottom_pulled!r} stage={stage_bounds!r}")

        # 5) Edge auto-pan during long-press drag near right edge
        cdp.evaluate("window.__directInputEvents = []", sid)
        cdp.call("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": 200, "y": 400, "id": 1}]}, session_id=sid)
        time.sleep(.46)
        edge_x = int(stage_bounds["right"] - 12)
        cdp.call("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": edge_x, "y": 400, "id": 1}]}, session_id=sid)
        edge_before = video_rect()
        cdp.evaluate("window.__directInputEvents = []", sid)
        time.sleep(0.32)
        edge_after = video_rect()
        hold_ops = [e["op"] for e in cdp.evaluate("window.__directInputEvents", sid)]
        if edge_after["left"] >= edge_before["left"] - 15:
            raise RuntimeError(f"Edge auto-pan did not pan leftward during hold: before={edge_before!r} after={edge_after!r}")
        if 1 not in hold_ops:
            raise RuntimeError(f"Edge auto-pan did not emit op=1 move frames during hold: {hold_ops!r}")
        touch("touchEnd", [])
        if 3 not in [e["op"] for e in cdp.evaluate("window.__directInputEvents", sid)]:
            raise RuntimeError("Edge auto-pan release missing op=3 frame")
        settled_before = video_rect()
        time.sleep(0.12)
        if abs(video_rect()["left"] - settled_before["left"]) >= 1.5:
            raise RuntimeError(f"Edge auto-pan continued after touchEnd: before={settled_before!r} after={video_rect()!r}")
        run_direct_touch_thumb_zoom_and_bounce_check(cdp, sid, video_rect, wait_until)
    finally:
        status_state.clear()
        status_state.update(prev_status)
        try:
            cdp.call("Target.closeTarget", {"targetId": target_id})
        except Exception:
            pass


def _desktop_status(display_id: str) -> dict[str, Any]:
    return {
        "name": "smoke-host", "platform": "macos", "codecs": ["H264"],
        "screenRecording": True, "accessibility": True, "virtualDisplays": True, "sameDevice": False,
        "displays": [{
            "id": display_id, "name": "Main", "width": 1920, "height": 1080,
            "pixelWidth": 1920, "pixelHeight": 1080, "isMain": True, "isVirtual": False, "canRestore": False,
        }],
        "language": "en", "update": None,
    }


def _open_check_target(cdp: Any) -> tuple[str, str]:
    target_id = cdp.call("Target.createTarget", {"url": "about:blank"})["targetId"]
    sid = cdp.call("Target.attachToTarget", {"targetId": target_id, "flatten": True})["sessionId"]
    cdp.call("Page.enable", session_id=sid)
    cdp.call("Runtime.enable", session_id=sid)
    cdp.call("Network.enable", session_id=sid)
    return target_id, sid


def run_folder_drop_error_check(
    cdp: Any,
    base_url: str,
    status_state: dict[str, Any],
    wait_until: Any,
) -> None:
    """Verify folder drag-and-drop mid-traversal read error aborts with 0 uploads and error toast."""
    prev_status = dict(status_state)
    status_state.clear()
    status_state.update(_desktop_status("drop-1"))
    target_id, sid = _open_check_target(cdp)
    try:
        cdp.call(
            "Page.addScriptToEvaluateOnNewDocument",
            {
                "source": """(() => {
                  window.__dropUploadCount = 0;
                  window.__dropSessionReady = false;
                  RTCPeerConnection.prototype.createOffer = () => {
                    window.__dropSessionReady = true;
                    return new Promise(() => {});
                  };
                  const origFetch = window.fetch;
                  window.fetch = (...args) => {
                    const url = typeof args[0] === 'string' ? args[0] : args[0]?.url || '';
                    if (url.includes('/api/files/upload')) window.__dropUploadCount += 1;
                    if (url.includes('/api/drop-target')) {
                      return Promise.resolve(new Response(JSON.stringify({ kind: 'downloads' }), {
                        status: 200, headers: { 'Content-Type': 'application/json' },
                      }));
                    }
                    return origFetch.apply(window, args);
                  };
                  const origXhrOpen = XMLHttpRequest.prototype.open;
                  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
                    if (String(url || '').includes('/api/files/upload')) window.__dropUploadCount += 1;
                    return origXhrOpen.call(this, method, url, ...rest);
                  };
                })()""",
            },
            session_id=sid,
        )
        cdp.call("Page.navigate", {"url": f"{base_url}/display/drop-1"}, session_id=sid)
        wait_until(
            lambda: cdp.evaluate(
                "window.__dropSessionReady === true && !!document.getElementById('stage') && !!document.getElementById('transferToast')",
                sid,
            ),
            "Timed out loading drop-1 for folder drag-and-drop error check",
        )
        cdp.evaluate(
            """(() => {
              window.__dropReadCalls = 0;
              const dirEntry = {
                isFile: false, isDirectory: true, name: 'broken-folder',
                createReader() {
                  return {
                    readEntries(onSuccess, onError) {
                      window.__dropReadCalls += 1;
                      if (window.__dropReadCalls === 1) {
                        onSuccess([{
                          isFile: true, isDirectory: false, name: 'first.txt',
                          file(cb) { cb(new File(['hello'], 'first.txt', { type: 'text/plain' })); },
                        }]);
                        return;
                      }
                      onError(new DOMException('Simulated read error', 'NotReadableError'));
                    },
                  };
                },
              };
              const ev = new Event('drop', { bubbles: true, cancelable: true });
              Object.defineProperty(ev, 'dataTransfer', {
                value: { types: ['Files'], items: [{ webkitGetAsEntry: () => dirEntry }], files: [] },
              });
              document.getElementById('stage').dispatchEvent(ev);
            })()""",
            sid,
        )
        wait_until(
            lambda: cdp.evaluate(
                "(() => { const el = document.getElementById('transferToast'); return Boolean(el && !el.hidden && el.classList.contains('visible')); })()",
                sid,
            ),
            "Timed out waiting for #transferToast error state on folder drop read error",
            timeout=5.0,
        )
        time.sleep(0.1)
        state = cdp.evaluate(
            """(() => {
              const el = document.getElementById('transferToast');
              return {
                uploads: window.__dropUploadCount,
                reads: window.__dropReadCalls,
                visible: Boolean(el && !el.hidden && el.classList.contains('visible')),
                text: document.getElementById('transferToastText')?.textContent?.trim() || '',
              };
            })()""",
            sid,
        )
        if state.get("uploads") != 0 or state.get("reads") != 2 or not state.get("visible") or "failed" not in state.get("text", "").lower():
            raise RuntimeError(f"Folder drop mid-traversal error check failed: {state!r}")
    finally:
        status_state.clear()
        status_state.update(prev_status)
        try:
            cdp.call("Target.closeTarget", {"targetId": target_id})
        except Exception:
            pass
def run_direct_touch_thumb_zoom_and_bounce_check(
    cdp: Any,
    sid: str,
    video_rect: Any,
    wait_until: Any,
) -> None:
    """Verify one-handed tap+drag zoom and rubber-band overscroll spring-back in Direct touch mode."""
    def touch(kind: str, pts: list[dict[str, int]]) -> None:
        cdp.call("Input.dispatchTouchEvent", {"type": kind, "touchPoints": pts}, session_id=sid)

    # 1) Rubber-band pull past left edge stretches beyond bound and springs back after touchEnd
    for _ in range(3):
        touch("touchStart", [{"x": 40, "y": 400, "id": 1}])
        for step in range(1, 7):
            touch("touchMove", [{"x": 40 + step * 55, "y": 400, "id": 1}])
            time.sleep(0.01)
        if _ < 2:
            touch("touchEnd", [])
    pulled = video_rect()
    touch("touchEnd", [])
    wait_until(
        lambda: video_rect()["left"] < pulled["left"] - 8,
        lambda: f"Rubber-band left pull did not spring back: pulled={pulled!r} now={video_rect()!r}",
        timeout=1.2,
    )
    time.sleep(0.35)

    # 2) One-handed thumb zoom: quick tap + immediate vertical drag down zooms in without a 2nd click
    before_zoom = video_rect()
    cdp.evaluate("window.__directInputEvents = []", sid)
    touch("touchStart", [{"x": 200, "y": 320, "id": 1}])
    time.sleep(0.02)
    touch("touchEnd", [])
    time.sleep(0.05)
    cdp.evaluate("window.__directInputEvents = []", sid)
    touch("touchStart", [{"x": 200, "y": 320, "id": 1}])
    for step in range(1, 8):
        touch("touchMove", [{"x": 200, "y": 320 + step * 16, "id": 1}])
        time.sleep(0.01)
    touch("touchEnd", [])
    after_zoom = video_rect()
    if after_zoom["width"] <= before_zoom["width"] * 1.25:
        raise RuntimeError(f"One-handed thumb zoom did not zoom in: before={before_zoom!r} after={after_zoom!r}")
    if cdp.evaluate("window.__directInputEvents", sid):
        raise RuntimeError(f"One-handed thumb zoom emitted mouse frames on 2nd touch: {cdp.evaluate('window.__directInputEvents', sid)!r}")
    time.sleep(0.35)

    # 3) Tap + 2nd touch long-press (>380ms) + vertical move stays a drag (does not enter thumb zoom)
    drag_before = video_rect()
    touch("touchStart", [{"x": 200, "y": 320, "id": 1}])
    time.sleep(0.02)
    touch("touchEnd", [])
    time.sleep(0.05)
    cdp.evaluate("window.__directInputEvents = []", sid)
    touch("touchStart", [{"x": 200, "y": 320, "id": 1}])
    wait_until(
        lambda: any(e["op"] == 2 for e in cdp.evaluate("window.__directInputEvents", sid)),
        "Timed out waiting for op=2 on 2nd-touch long press",
        timeout=1.2,
    )
    for step in range(1, 5):
        touch("touchMove", [{"x": 200, "y": 320 + step * 16, "id": 1}])
        time.sleep(0.015)
    touch("touchEnd", [])
    wait_until(
        lambda: any(e["op"] == 3 for e in cdp.evaluate("window.__directInputEvents", sid)),
        "Timed out waiting for op=3 on 2nd-touch long press release",
        timeout=1.0,
    )
    drag_ops = [e["op"] for e in cdp.evaluate("window.__directInputEvents", sid)]
    drag_after = video_rect()
    if abs(drag_after["width"] - drag_before["width"]) >= 1.5 or 1 not in drag_ops:
        raise RuntimeError(f"2nd-touch long-press entered thumb zoom instead of drag: before={drag_before!r} after={drag_after!r} ops={drag_ops!r}")

    # 4) 2-finger scroll flick emits decaying op=4 wheel frames after touchEnd, and catch-tap brakes it
    cdp.evaluate("window.__directInputEvents = []", sid)
    touch("touchStart", [{"x": 180, "y": 500, "id": 1}, {"x": 230, "y": 500, "id": 2}])
    for step in range(1, 6):
        y = 500 - step * 28
        touch("touchMove", [{"x": 180, "y": y, "id": 1}, {"x": 230, "y": y, "id": 2}])
        time.sleep(0.01)
    touch("touchEnd", [])
    cdp.evaluate("window.__directInputEvents = []", sid)
    wait_until(
        lambda: sum(1 for e in cdp.evaluate("window.__directInputEvents", sid) if e["op"] == 4) >= 3,
        "2-finger scroll flick did not emit post-release inertia wheel frames",
        timeout=0.6,
    )
    touch("touchStart", [{"x": 200, "y": 400, "id": 1}])
    time.sleep(0.02)
    touch("touchEnd", [])
    cdp.evaluate("window.__directInputEvents = []", sid)
    time.sleep(0.08)
    after_brake = cdp.evaluate("window.__directInputEvents", sid)
    if after_brake:
        raise RuntimeError(f"Catch-tap did not brake 2-finger scroll inertia cleanly: {after_brake!r}")

    # 5) Backpressured scroll inertia clears pendingWheel on catch-tap before channel drains
    touch("touchStart", [{"x": 180, "y": 500, "id": 1}, {"x": 230, "y": 500, "id": 2}])
    for step in range(1, 6):
        y = 500 - step * 28
        touch("touchMove", [{"x": 180, "y": y, "id": 1}, {"x": 230, "y": y, "id": 2}])
        time.sleep(0.01)
    cdp.evaluate("window.__directInputCh.bufferedAmount = 4096", sid)
    touch("touchEnd", [])
    time.sleep(0.06)
    cdp.evaluate("window.__directInputEvents = []", sid)
    touch("touchStart", [{"x": 200, "y": 400, "id": 1}])
    time.sleep(0.02)
    touch("touchEnd", [])
    cdp.evaluate("window.__directInputCh.bufferedAmount = 0; window.__directInputCh.onbufferedamountlow?.()", sid)
    time.sleep(0.08)
    drained = cdp.evaluate("window.__directInputEvents", sid)
    if drained:
        raise RuntimeError(f"Queued scroll inertia wheel flushed after catch-tap brake: {drained!r}")

    # 6) Zoom back to 1x via thumb zoom up, then thumb-zoom from empty bottom letterbox with 0 clicks
    touch("touchStart", [{"x": 200, "y": 560, "id": 1}])
    time.sleep(0.02)
    touch("touchEnd", [])
    time.sleep(0.05)
    touch("touchStart", [{"x": 200, "y": 560, "id": 1}])
    for step in range(1, 12):
        touch("touchMove", [{"x": 200, "y": 560 - step * 35, "id": 1}])
        time.sleep(0.01)
    touch("touchEnd", [])
    wait_until(lambda: video_rect()["width"] <= 405, "Failed to zoom back to 1x", timeout=1.2)
    base_1x = video_rect()
    letterbox_y = int(base_1x["top"] + base_1x["height"] + 80)
    cdp.evaluate("window.__directInputEvents = []", sid)
    touch("touchStart", [{"x": 320, "y": letterbox_y, "id": 1}])
    time.sleep(0.02)
    touch("touchEnd", [])
    time.sleep(0.05)
    touch("touchStart", [{"x": 320, "y": letterbox_y, "id": 1}])
    for step in range(1, 8):
        touch("touchMove", [{"x": 320, "y": letterbox_y + step * 16, "id": 1}])
        time.sleep(0.01)
    touch("touchEnd", [])
    zoomed_from_bar = video_rect()
    center_before = base_1x["left"] + base_1x["width"] / 2
    center_after = zoomed_from_bar["left"] + zoomed_from_bar["width"] / 2
    if zoomed_from_bar["width"] <= base_1x["width"] * 1.4 or abs(center_after - center_before) > 3.0:
        raise RuntimeError(f"Thumb zoom from bottom letterbox did not zoom around center: base={base_1x!r} after={zoomed_from_bar!r}")
    if cdp.evaluate("window.__directInputEvents", sid):
        raise RuntimeError(f"Letterbox thumb zoom emitted remote clicks: {cdp.evaluate('window.__directInputEvents', sid)!r}")


def run_desktop_and_orientation_checks(
    cdp: Any,
    base_url: str,
    status_state: dict[str, Any],
    mode_requests: list[tuple[str, dict[str, Any]]],
    wait_until: Any,
) -> None:
    run_match_screen_orientation_check(cdp, base_url, status_state, mode_requests, wait_until)
    run_desktop_actual_scaling_check(cdp, base_url, status_state, wait_until)

def _open_target(cdp: Any) -> tuple[str, str]:
    target_id = cdp.call("Target.createTarget", {"url": "about:blank"})["targetId"]
    sid = cdp.call("Target.attachToTarget", {"targetId": target_id, "flatten": True})["sessionId"]
    cdp.call("Target.activateTarget", {"targetId": target_id})
    cdp.call("Page.enable", session_id=sid)
    cdp.call("Runtime.enable", session_id=sid)
    cdp.call("Network.enable", session_id=sid)
    return target_id, sid


def _close_target(cdp: Any, target_id: str, sid: str, *, clear_touch: bool = False) -> None:
    try:
        cdp.call("Emulation.clearDeviceMetricsOverride", session_id=sid)
    except Exception:
        pass
    if clear_touch:
        try:
            cdp.call("Emulation.setTouchEmulationEnabled", {"enabled": False}, session_id=sid)
        except Exception:
            pass
    try:
        cdp.call("Target.closeTarget", {"targetId": target_id})
    except Exception:
        pass



def run_desktop_hover_60hz_pacing_check(
    cdp: Any,
    base_url: str,
    status_state: dict[str, Any],
    wait_until: Any,
) -> None:
    """Verify 60Hz hover mousemove avoids mid-frame settle retransmits and settles after stop."""
    prev_status = dict(status_state)
    status_state.clear()
    status_state.update({
        "name": "smoke-host",
        "platform": "macos",
        "codecs": ["H264"],
        "screenRecording": True,
        "accessibility": True,
        "virtualDisplays": True,
        "displayModes": True,
        "sameDevice": False,
        "displays": [
            {
                "id": "hover-60hz-1",
                "name": "Main",
                "width": 1920,
                "height": 1080,
                "pixelWidth": 1920,
                "pixelHeight": 1080,
                "primary": True,
                "isVirtual": False,
                "canRestore": False,
            }
        ],
        "language": "en",
        "update": None,
    })
    target_id, sid = _open_target(cdp)
    try:
        cdp.call(
            "Emulation.setDeviceMetricsOverride",
            {"width": 1280, "height": 800, "deviceScaleFactor": 1, "mobile": False},
            session_id=sid,
        )
        cdp.call(
            "Page.addScriptToEvaluateOnNewDocument",
            {
                "source": """(() => {
                  window.__hoverMouseMoves = [];
                  window.__hoverMouseOpen = false;
                  RTCPeerConnection.prototype.createOffer = () => new Promise(() => {});
                  const origCreateDC = RTCPeerConnection.prototype.createDataChannel;
                  RTCPeerConnection.prototype.createDataChannel = function (label, opts) {
                    if (label === 'input' || label === 'mouse') {
                      if (label === 'mouse') window.__hoverMouseOpen = true;
                      return {
                        label,
                        readyState: 'open',
                        bufferedAmount: 0,
                        bufferedAmountLowThreshold: 0,
                        addEventListener() {},
                        removeEventListener() {},
                        close() {},
                        send(data) {
                          if (label !== 'mouse') return;
                          const u8 = data instanceof Uint8Array
                            ? data
                            : ArrayBuffer.isView(data)
                              ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
                              : data instanceof ArrayBuffer
                                ? new Uint8Array(data)
                                : null;
                          if (u8 && u8.length >= 10 && u8[0] === 0x01) {
                            const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
                            window.__hoverMouseMoves.push({
                              t: performance.now(),
                              ux: view.getUint16(2, true),
                              uy: view.getUint16(4, true),
                              seq: view.getUint32(6, true),
                            });
                          }
                        },
                      };
                    }
                    return origCreateDC.call(this, label, opts);
                  };
                })()""",
            },
            session_id=sid,
        )
        cdp.call("Page.navigate", {"url": f"{base_url}/display/hover-60hz-1"}, session_id=sid)
        wait_until(
            lambda: cdp.evaluate(
                "window.__hoverMouseOpen === true && !!document.getElementById('screen')",
                sid,
            ),
            "Timed out loading hover-60hz-1 for 60Hz hover pacing check",
        )
        rect = cdp.evaluate(
            """(async () => {
              const canvas = document.createElement('canvas');
              canvas.width = 1920;
              canvas.height = 1080;
              canvas.getContext('2d').fillRect(0, 0, 1920, 1080);
              const video = document.getElementById('screen');
              window.__hoverStream = canvas.captureStream(5);
              video.srcObject = window.__hoverStream;
              await video.play();
              video.dispatchEvent(new Event('resize'));
              document.getElementById('connection').style.display = 'none';
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
              const r = video.getBoundingClientRect();
              return { left: r.left, top: r.top, width: r.width, height: r.height };
            })()""",
            sid,
        )
        if not rect or rect["width"] < 200 or rect["height"] < 100:
            raise RuntimeError(f"Unexpected #screen rect for 60Hz hover pacing check: {rect!r}")

        cdp.evaluate("window.__hoverMouseMoves = []", sid)
        move_count = 30
        start_x = rect["left"] + rect["width"] * 0.1
        y = rect["top"] + rect["height"] * 0.5
        step_slow = (rect["width"] * 0.2) / 15.0
        step_fast = (rect["width"] * 0.55) / 15.0
        x = start_x
        next_t = time.monotonic()
        for i in range(move_count):
            x += step_slow if i < 15 else step_fast
            cdp.call(
                "Input.dispatchMouseEvent",
                {"type": "mouseMoved", "x": round(x, 1), "y": round(y, 1)},
                session_id=sid,
            )
            if i + 1 < move_count:
                next_t += 1.0 / 60.0
                rem = next_t - time.monotonic()
                if rem > 0:
                    time.sleep(rem)

        during = cdp.evaluate("window.__hoverMouseMoves.slice()", sid)
        ratio = len(during) / move_count
        if len(during) < move_count - 2 or ratio > 1.15:
            raise RuntimeError(
                f"60Hz hover sweep sent {len(during)} BIN_MOUSE_MOVE frames for {move_count} moves "
                f"(ratio={ratio:.2f}, expected <= 1.15)"
            )

        last_move = during[-1]
        wait_until(
            lambda: cdp.evaluate(f"window.__hoverMouseMoves.length > {len(during)}", sid),
            "Expected post-stop settle retransmit after 60Hz hover sweep stopped",
            timeout=0.3,
        )
        after = cdp.evaluate("window.__hoverMouseMoves.slice()", sid)
        settle = after[len(during)]
        settle_dt = settle["t"] - last_move["t"]
        if (
            settle["ux"] != last_move["ux"]
            or settle["uy"] != last_move["uy"]
            or settle["seq"] <= last_move["seq"]
            or settle_dt < 18.0
        ):
            raise RuntimeError(
                f"Unexpected post-stop settle frame: last={last_move!r} settle={settle!r} dt={settle_dt:.1f}ms"
            )
    finally:
        try:
            cdp.evaluate(
                """(() => {
                  if (window.__hoverStream) {
                    for (const t of window.__hoverStream.getTracks()) t.stop();
                    delete window.__hoverStream;
                  }
                })()""",
                sid,
            )
        except Exception:
            pass
        status_state.clear()
        status_state.update(prev_status)
        _close_target(cdp, target_id, sid)


