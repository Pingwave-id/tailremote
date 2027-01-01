import { api, readStorage, writeStorage } from './api.js';
import { displayModeControls, getDisplayModeVersion, resolveOfferMaxSize, viewerMatchTarget, windowsDisplayModes } from './display-mode.js';
import { localizeError, t } from './i18n.js';

const $ = (id) => document.getElementById(id);

function installBarDrag(toolbar, clearHideTimer, scheduleHide, restoreStageFocus) {
  const viewer = $('viewer');
  const key = 'tailremote.barOffset';
  let ratio = Math.max(-1, Math.min(1, Number(readStorage('localStorage', key)) || 0));
  let limit = 0;
  let offset = 0;
  let pointer = null;
  let suppressClick = false;
  let resizeFrame = 0;

  function position(x) {
    offset = x;
    viewer.style.setProperty('--bar-x', x + 'px');
  }

  function clamp(x) {
    return Math.max(-limit, Math.min(limit, x));
  }

  function resize() {
    const width = window.innerWidth;
    const margin = Math.max(48, Math.round(width * 0.08));
    limit = Math.max(0, Math.floor((width - toolbar.offsetWidth) / 2 - margin));
    const x = pointer?.dragging ? clamp(offset) : Math.round(ratio * limit);
    if (x === offset && !resizeFrame) return;
    cancelAnimationFrame(resizeFrame);
    viewer.classList.add('bar-resizing');
    position(x);
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = requestAnimationFrame(() => {
        resizeFrame = 0;
        viewer.classList.remove('bar-resizing');
      });
    });
  }
  new ResizeObserver(resize).observe(toolbar);
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', resize);

  function start(e) {
    if (!e.isPrimary || e.button !== 0 || pointer) return;
    suppressClick = false;
    if (!limit) return;
    pointer = { id: e.pointerId, bar: e.currentTarget, start: e.clientX, offset };
    pointer.bar.addEventListener('lostpointercapture', finish);
    window.addEventListener('blur', finish);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', finish, true);
    window.addEventListener('pointercancel', finish, true);
  }

  function move(e) {
    if (e.pointerId !== pointer.id) return;
    const dx = e.clientX - pointer.start;
    if (!pointer.dragging) {
      if (Math.abs(dx) <= 6) return;
      pointer.dragging = true;
      try { pointer.bar.setPointerCapture(e.pointerId); } catch {}
      clearHideTimer();
      viewer.classList.add('bar-dragging');
    }
    const x = pointer.offset + dx;
    position(Math.abs(x) <= 18 ? 0 : clamp(x));
  }

  function finish(e) {
    const { id, bar, dragging } = pointer;
    if (e.type !== 'blur' && e.pointerId !== id) return;
    if (e.type === 'lostpointercapture' && e.target !== bar) return;
    bar.removeEventListener('lostpointercapture', finish);
    window.removeEventListener('blur', finish);
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', finish, true);
    window.removeEventListener('pointercancel', finish, true);
    pointer = null;
    if (!dragging) return;
    try {
      if (bar.hasPointerCapture?.(id)) bar.releasePointerCapture(id);
    } catch {}
    suppressClick = true;
    if (e.type !== 'pointerup') {
      position(Math.round(ratio * limit));
    } else if (limit) {
      ratio = offset / limit;
      writeStorage('localStorage', key, String(ratio));
    }
    viewer.classList.remove('bar-dragging');
    restoreStageFocus(bar);
    if (e.pointerType === 'mouse' && bar === toolbar && toolbar.matches(':hover')) return;
    scheduleHide();
  }

  for (const bar of [toolbar, $('revealBar')]) {
    bar.addEventListener('pointerdown', start);
    bar.addEventListener('click', (e) => {
      if (!suppressClick || !e.detail) return;
      suppressClick = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
  }
}

export function formatNetworkPath(path) {
  if (!path) return '';
  if (path === 'direct') return 'Direct';
  if (path === 'peer-relay') return 'Peer relay';
  if (path.startsWith('relay:')) {
    const region = path.slice(6).trim();
    return region ? 'DERP (' + region + ')' : 'DERP';
  }
  return '';
}

function el(tag, text, css) {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (css) n.className = css;
  return n;
}

function rowIconSvg(d) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

function segmentedField(parent, label, choices, selected, onChange) {
  const row = el('div', null, 'field');
  const group = el('div', null, 'segmented');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  const buttons = [];
  for (const [value, title] of choices) {
    const button = el('button', title);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(value === selected));
    button.onclick = () => {
      for (const item of buttons) item.setAttribute('aria-pressed', String(item === button));
      onChange(value);
    };
    buttons.push(button);
    group.append(button);
  }
  row.append(el('span', label), group);
  parent.append(row);
  return row;
}

export function installPanels({
  panel,
  toolbar,
  zoom,
  touchViewer,
  input,
  getHost,
  setHost,
  getDisplay,
  setDisplay,
  getPrefs,
  getCurrent,
  save,
  streamMode,
  enqueueStreamUpdate,
  selectDisplay,
  beginSelection,
  getSelectionGeneration,
  isSelectionCurrent,
  connect,
  load,
  refreshBadges,
  refreshHud,
  onDataSaverDisabled,
  scheduleHide,
  clearHideTimer,
  onHostUpdate,
  isHostUpdating,
  showToast,
  restoreStageFocus,
}) {
  installBarDrag(toolbar, clearHideTimer, scheduleHide, restoreStageFocus);
  const content = $('panelContent');
  let activeTrigger = null;
  let statTimer = null;
  let disposeModes = () => {};
  let syncDataSaverUi = null;
  let syncOpenDisplayPanel = null;
  let creatingVirtualDisplay = false;

  let update = null;
  let autoPromptedUpdateKey = '';
  const UPDATE_SKIP_KEY = 'tailremote.skippedUpdateVersion';
  const updateButton = $('updateButton');
  const busyUpdate = () => ['downloading', 'verifying', 'installing'].includes(update?.state);
  const updateVersion = () => update?.available || '';

  function readSkippedUpdateVersion() {
    try {
      return globalThis.localStorage?.getItem(UPDATE_SKIP_KEY) || '';
    } catch {
      return '';
    }
  }

  function writeSkippedUpdateVersion(version) {
    try {
      if (version) globalThis.localStorage?.setItem(UPDATE_SKIP_KEY, version);
      else globalThis.localStorage?.removeItem(UPDATE_SKIP_KEY);
    } catch {}
  }

  function maybePromptUpdate() {
    if (update?.state !== 'available' || isHostUpdating?.()) return;
    const version = updateVersion();
    if (!version) return;
    const skipped = readSkippedUpdateVersion();
    if (skipped === version) return;
    if (skipped) writeSkippedUpdateVersion('');
    if (!getPrefs() || !getDisplay() || autoPromptedUpdateKey === version) return;
    if (panel.open && activeTrigger === updateButton) {
      autoPromptedUpdateKey = version;
      renderUpdate();
      return;
    }
    if (openPanel(t('update.panelTitle'), updateButton)) {
      autoPromptedUpdateKey = version;
      renderUpdate();
    }
  }

  function refreshUpdate(next) {
    update = next;
    const state = update?.state || 'available';
    updateButton.hidden = !update || !(update.available || ['available', 'downloading', 'verifying', 'installing', 'error'].includes(state));
    updateButton.dataset.state = state;
    const pct = Math.round(Math.min(1, Math.max(0, Number(update?.progress) || 0)) * 100);
    updateButton.style.setProperty('--update-progress', state === 'downloading' ? pct : 30);
    updateButton.title = t('update.buttonTitle', { version: update?.available || '' });
    if (!update || state === 'idle') autoPromptedUpdateKey = '';
    const version = updateVersion();
    const skipped = readSkippedUpdateVersion();
    if (version && skipped && skipped !== version) writeSkippedUpdateVersion('');
    if (panel.open && activeTrigger === updateButton) {
      if (update) renderUpdate();
      else closePanel();
    }
    if (update) maybePromptUpdate();
  }

  function renderUpdate() {
    if (!update) return;
    content.replaceChildren();
    const card = el('div', null, 'updateCard');
    const header = el('div', null, 'updateHeader');
    header.append(el('span', t('update.panelTitle'), 'updateTitle'),
      el('span', update.available ? `v${update.available}` : '', 'updateVersion'));
    card.append(header);
    if (update.notes) card.append(el('div', update.notes, 'updateNotes'));
    if (busyUpdate()) {
      const wrap = el('div', null, 'updateProgressWrap');
      const track = el('div', null, 'updateProgressTrack');
      const fill = el('div', null, 'updateProgressFill');
      const pct = Math.round(Math.min(1, Math.max(0, Number(update.progress) || 0)) * 100);
      if (update.state === 'downloading') fill.style.width = `${pct}%`;
      else fill.classList.add('indeterminate');
      track.append(fill);
      wrap.append(track, el('div', t('update.' + update.state, { version: update.available, pct }), 'updateStatus'));
      card.append(wrap);
    }
    if (update.state === 'error') card.append(el('div', update.error ? localizeError(update.error) : t('update.failed'), 'updateError'));
    if (!busyUpdate()) {
      const actions = el('div', null, 'updateActions');
      const later = el('button', t('update.later'), 'updateSecondary');
      later.type = 'button';
      later.onclick = () => {
        const version = updateVersion();
        if (version) writeSkippedUpdateVersion(version);
        closePanel();
      };
      const button = el('button', t('update.now'), 'updatePrimary');
      button.type = 'button';
      button.onclick = async () => {
        const version = updateVersion();
        if (version && readSkippedUpdateVersion() === version) writeSkippedUpdateVersion('');
        button.disabled = true;
        try {
          const result = await api('/api/update/install', 'POST');
          onHostUpdate(result.update);
        } catch (error) {
          onHostUpdate({ ...update, state: 'error', error: error.detail || error.message });
        }
      };
      actions.append(later, button);
      card.append(actions);
    }
    content.append(card);
  }

  updateButton.onclick = () => {
    if (update && openPanel(t('update.panelTitle'), updateButton)) renderUpdate();
  };

  function closePanel() {
    if (!panel.open) return;
    disposeModes();
    panel.close();
  }

  function openPanel(title, trigger, kind = '') {
    if (!getPrefs() || !getDisplay()) return false;
    if (panel.open && activeTrigger === trigger) {
      closePanel();
      return false;
    }
    if (activeTrigger) activeTrigger.setAttribute('aria-expanded', 'false');
    clearInterval(statTimer);
    input.releaseAll();
    disposeModes();
    syncDataSaverUi = null;
    syncOpenDisplayPanel = null;
    content.replaceChildren();
    if (kind) panel.dataset.kind = kind;
    else delete panel.dataset.kind;
    panel.setAttribute('aria-label', title);
    activeTrigger = trigger || null;
    if (activeTrigger) activeTrigger.setAttribute('aria-expanded', 'true');
    if (!panel.open) panel.show();
    clearHideTimer();
    return true;
  }

  panel.addEventListener('close', () => {
    if (panel.open) return;
    delete panel.dataset.kind;
    disposeModes();
    syncDataSaverUi = null;
    syncOpenDisplayPanel = null;
    clearInterval(statTimer);
    const trigger = activeTrigger;
    if (activeTrigger) {
      activeTrigger.setAttribute('aria-expanded', 'false');
      activeTrigger = null;
    }
    restoreStageFocus?.(panel);
    if (trigger) restoreStageFocus?.(trigger);
    scheduleHide();
  });
  document.addEventListener('pointerdown', (e) => {
    if (!panel.open) return;
    if (panel.contains(e.target) || toolbar.contains(e.target)) return;
    if (panel.querySelector('details[open]')) return;
    closePanel();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && panel.open) {
      e.preventDefault();
      closePanel();
    }
  });

  async function openDisplayPanel(trigger = $('displayButton')) {
    if (!openPanel(t('toolbar.display'), trigger, 'display')) return;
    const listBox = el('div', null, 'displaySection');
    content.append(listBox);

    const hostSnapshot = getHost();
    const clearDisplayError = () => listBox.querySelectorAll('.displayError').forEach((n) => n.remove());
    const showDisplayError = (msg) => {
      clearDisplayError();
      listBox.append(el('p', msg, 'sub displayError'));
    };

    const renderDisplayList = (hostData) => {
      const nodes = [];
      const activeDisplay = getDisplay();
      for (const d of hostData.displays || []) {
        const isCurrent = d.id === activeDisplay?.id;
        const row = el('div', null, 'displayRow' + (isCurrent ? ' active' : ''));
        const main = el('button', null, 'displayRowMain');
        main.type = 'button';
        main.disabled = isCurrent;
        if (isCurrent) main.setAttribute('aria-current', 'true');
        const info = el('span', null, 'rowInfo');
        const scaleText = Number((d.pixelWidth / d.width).toFixed(2)) + '×';
        info.append(
          el('span', d.name, 'rowTitle'),
          el('span', `${d.width} × ${d.height} · ${scaleText}`, 'rowMeta'),
        );
        main.append(info);
        main.onclick = () => {
          if (d.id === getDisplay()?.id) return;
          closePanel();
          selectDisplay(d, true);
        };

        const actions = el('div', null, 'displayRowActions');
        if (d.isVirtual) {
          const remove = el('button', null, 'rowIconBtn danger');
          remove.type = 'button';
          remove.title = t('panel.removeVirtual');
          remove.setAttribute('aria-label', t('panel.removeVirtual'));
          remove.append(rowIconSvg('M4.5 4.5l7 7M11.5 4.5l-7 7'));
          remove.onclick = async () => {
            clearDisplayError();
            remove.disabled = true;
            const removalGeneration = getSelectionGeneration();
            try {
              await api('/api/displays/' + encodeURIComponent(d.id), 'DELETE');
              if (!isSelectionCurrent(removalGeneration)) return;
              closePanel();
              if (getDisplay()?.id === d.id) {
                const refreshed = await api('/api/status');
                if (!isSelectionCurrent(removalGeneration)) return;
                setHost(refreshed);
                const fallback = refreshed.displays.find((item) => item.primary) || refreshed.displays[0];
                if (fallback) await selectDisplay(fallback, true);
                else {
                  history.replaceState(null, '', '/');
                  await load();
                }
              }
            } catch (error) {
              remove.disabled = false;
              showDisplayError(error.message);
            }
          };
          actions.append(remove);
        }

        const link = el('a', null, 'rowIconBtn');
        link.href = '/display/' + encodeURIComponent(d.id);
        link.target = '_blank';
        link.rel = 'noopener';
        link.title = t('panel.openNewTab');
        link.setAttribute('aria-label', t('panel.openNamedNewTab', { name: d.name }));
        link.append(rowIconSvg('M5.5 4.5h6v6M11.5 4.5l-7 7'));
        actions.append(link);
        row.append(main, actions);
        nodes.push(row);
      }

      if (hostData.virtualDisplays !== false && !(hostData.displays || []).some((d) => d.isVirtual)) {
        const add = el('button', t('panel.addVirtualRow'), 'addVirtualRow');
        add.type = 'button';
        add.title = t('panel.addVirtualTitle');
        add.disabled = creatingVirtualDisplay;
        add.onclick = async () => {
          if (creatingVirtualDisplay) return;
          clearDisplayError();
          creatingVirtualDisplay = true;
          add.disabled = true;
          const creationGeneration = beginSelection();
          closePanel();
          const driverHintTimer =
            hostData.platform === 'windows' && showToast
              ? setTimeout(() => {
                  if (isSelectionCurrent(creationGeneration)) showToast(t('panel.addingVirtualDriver'), 8000);
                }, 1000)
              : null;
          try {
            const created = await api('/api/displays', 'POST', viewerMatchTarget(hostData.platform, { virtual: true }));
            if (!isSelectionCurrent(creationGeneration)) return;
            await selectDisplay(created, true, creationGeneration);
          } catch (error) {
            if (!isSelectionCurrent(creationGeneration)) return;
            if (showToast) showToast(error.message, 5000);
            else showDisplayError(error.message);
          } finally {
            creatingVirtualDisplay = false;
            if (driverHintTimer) clearTimeout(driverHintTimer);
            const activeAdd = content.querySelector('.addVirtualRow');
            if (activeAdd) activeAdd.disabled = false;
          }
        };
        nodes.push(add);
      }
      listBox.replaceChildren(...nodes);
    };

    // Render cached displays immediately on open.
    renderDisplayList(hostSnapshot);

    const showModes =
      hostSnapshot.displayModes !== false &&
      (hostSnapshot.platform !== 'linux' || Boolean(getDisplay()?.isVirtual));
    let modeHost = null;
    const geometryChanged = (a, b) =>
      !a || !b || a.width !== b.width || a.height !== b.height || a.pixelWidth !== b.pixelWidth || a.pixelHeight !== b.pixelHeight;
    const renderModeControls = (hostData) => {
      if (!modeHost || !showModes) return;
      disposeModes();
      modeHost.replaceChildren();
      const generation = getSelectionGeneration();
      const modeChanged = (updated, applied) => {
        const prevDisplay = getDisplay();
        if (!isSelectionCurrent(generation) || prevDisplay?.id !== updated.id) return;
        const resized = geometryChanged(prevDisplay, updated);
        const currentHost = getHost();
        if (currentHost?.displays) {
          setHost({
            ...currentHost,
            displays: currentHost.displays.map((d) => (d.id === updated.id ? updated : d)),
          });
        }
        setDisplay(updated);
        refreshBadges();
        if (!touchViewer && getPrefs() && (applied || resized)) zoom.setViewMode(getPrefs().view);
        if (listBox.isConnected) {
          const activeMeta = listBox.querySelector('.displayRow.active .rowMeta');
          if (activeMeta) {
            const scaleText = Number((updated.pixelWidth / updated.width).toFixed(2)) + '×';
            activeMeta.textContent = `${updated.width} × ${updated.height} · ${scaleText}`;
          }
        } else if (applied) {
          syncOpenDisplayPanel?.(updated);
        }
        const connState = getCurrent()?.pc?.connectionState;
        if (applied && (updated.reconnectRequired || !getCurrent()?.id || connState === 'failed' || connState === 'disconnected' || connState === 'closed')) return connect();
      };
      if (hostData.platform === 'windows') {
        disposeModes = windowsDisplayModes(modeHost, getDisplay(), modeChanged, () => getCurrent()?.id);
      } else {
        disposeModes = displayModeControls(modeHost, getDisplay().id, modeChanged, hostData);
      }
    };
    syncOpenDisplayPanel = (updated) => {
      if (!listBox.isConnected || getDisplay()?.id !== updated.id) return;
      const activeMeta = listBox.querySelector('.displayRow.active .rowMeta');
      if (activeMeta) {
        const scaleText = Number((updated.pixelWidth / updated.width).toFixed(2)) + '×';
        activeMeta.textContent = `${updated.width} × ${updated.height} · ${scaleText}`;
      }
      if (!modeHost?.querySelector('fieldset:disabled')) renderModeControls(getHost());
    };
    if (!touchViewer || showModes) {
      content.append(el('div', null, 'panelDivider'));

      const controlsBox = el('div', null, 'controlsSection');
      content.append(controlsBox);
      if (!touchViewer) {
        segmentedField(
          controlsBox,
          t('panel.scale'),
          [
            ['fit', t('panel.fit')],
            ['actual', t('panel.actual')],
          ],
          zoom.viewMode,
          (mode) => {
            const prefs = getPrefs();
            if (!prefs || (prefs.view === mode && zoom.viewMode === mode)) return;
            prefs.view = mode;
            save();
            zoom.setViewMode(mode);
          },
        );
      }
      if (showModes) {
        modeHost = el('div', null, 'modeHost');
        controlsBox.append(modeHost);
        renderModeControls(hostSnapshot);
      }
    }
    const generation = getSelectionGeneration();
    const listSignature = (h) =>
      JSON.stringify([
        h.virtualDisplays !== false,
        (h.displays || []).map((d) => [d.id, d.name, d.width, d.height, d.pixelWidth, d.pixelHeight, Boolean(d.isVirtual), Boolean(d.canRestore)]),
      ]);
    const initialSignature = listSignature(hostSnapshot);

    const statusVersion = getDisplayModeVersion();
    let latestHost;
    try {
      latestHost = await api('/api/status');
      if (!isSelectionCurrent(generation) || !listBox.isConnected) return;
      if (statusVersion !== getDisplayModeVersion() || modeHost?.querySelector('fieldset:disabled')) return;
      setHost(latestHost);
    } catch (error) {
      if (listBox.isConnected) listBox.append(el('p', error.message, 'sub'));
      return;
    }
    const prevDisplay = getDisplay();
    if (!prevDisplay) return;
    const latestDisplay = (latestHost.displays || []).find((d) => d.id === prevDisplay.id);
    const resized = Boolean(latestDisplay && geometryChanged(prevDisplay, latestDisplay));
    const displayChanged =
      resized ||
      (latestDisplay &&
        (Boolean(latestDisplay.canRestore) !== Boolean(prevDisplay.canRestore) ||
          Boolean(latestDisplay.isVirtual) !== Boolean(prevDisplay.isVirtual)));
    if (displayChanged) {
      setDisplay(latestDisplay);
      refreshBadges();
      if (!touchViewer && resized && getPrefs()) zoom.setViewMode(getPrefs().view);
    }
    if (listSignature(latestHost) !== initialSignature) {
      renderDisplayList(latestHost);
    }
    if (displayChanged) {
      renderModeControls(latestHost);
    }
  }
  $('displayButton').onclick = () => openDisplayPanel($('displayButton'));

  function preference(key, value) {
    const prefs = getPrefs();
    if (prefs[key] === value) return;
    prefs[key] = value;
    save();
    refreshBadges();
    connect();
  }

  function updateLiveStream(payload, onSuccess) {
    const session = getCurrent();
    if (session) session.pendingFps = payload.fps;
    enqueueStreamUpdate(session, async () => {
      try {
        while (session?.switching) {
          await session.switching;
          if (getCurrent() !== session) return;
        }
        await applyLiveStream(payload, (cur) => {
          if (cur.pendingFps === payload.fps) cur.pendingFps = null;
          onSuccess?.(cur);
        });
      } finally {
        if (session && session.pendingFps === payload.fps) session.pendingFps = null;
      }
    });
  }

  async function applyLiveStream(payload, onSuccess) {
    const current = getCurrent();
    if (current?.id) {
      try {
        const sizeChanged = payload.updateMaxSize &&
          ((current.offerMaxSize?.maxWidth ?? 0) !== payload.maxWidth ||
           (current.offerMaxSize?.maxHeight ?? 0) !== payload.maxHeight);
        const res = await api('/api/sessions/' + encodeURIComponent(current.id) + '/stream', 'POST', payload);
        if (!sizeChanged || res?.maxSizeApplied === true) {
          if (getCurrent() === current) onSuccess?.(current);
          return;
        }
      } catch {
      }
    }
    if (current !== getCurrent()) return;
    connect();
  }

  function setDataSaver(enabled) {
    const currentPrefs = getPrefs();
    if (!currentPrefs) return;
    currentPrefs.dataSaver = Boolean(enabled);
    const mode = streamMode(currentPrefs);
    currentPrefs.fps = mode.fps;
    save();
    refreshBadges();
    syncDataSaverUi?.(currentPrefs.dataSaver);
    const nextMaxSize = resolveOfferMaxSize(touchViewer, getDisplay(), currentPrefs.dataSaver);
    updateLiveStream({
      fps: mode.fps,
      updateBitrate: true,
      maxBitrateMbps: mode.maxBitrateMbps,
      updateMaxSize: true,
      maxWidth: nextMaxSize?.maxWidth ?? 0,
      maxHeight: nextMaxSize?.maxHeight ?? 0,
    }, (session) => {
      session.offerMaxSize = nextMaxSize;
      session.fps = mode.fps;
      if (!enabled && !getPrefs()?.dataSaver) onDataSaverDisabled?.();
    });
  }

  $('qualityButton').onclick = () => {
    if (!openPanel(t('toolbar.stream'), $('qualityButton'))) return;
    const prefs = getPrefs();
    const modeRow = segmentedField(
      content,
      t('panel.streamMode'),
      [
        ['auto', t('panel.auto')],
        ['saver', t('panel.dataSaver')],
      ],
      prefs.dataSaver ? 'saver' : 'auto',
      (value) => setDataSaver(value === 'saver'),
    );
    const modeButtons = [...modeRow.querySelectorAll('.segmented button')];
    syncDataSaverUi = (isSaver) => {
      if (modeButtons[0]) modeButtons[0].setAttribute('aria-pressed', String(!isSaver));
      if (modeButtons[1]) modeButtons[1].setAttribute('aria-pressed', String(Boolean(isSaver)));
    };
    content.append(el('p', t('panel.streamModeDesc'), 'sub'));
    segmentedField(
      content,
      t('panel.statsHud'),
      [
        ['off', t('panel.off')],
        ['on', t('panel.on')],
      ],
      prefs.hud ? 'on' : 'off',
      (v) => {
        const currentPrefs = getPrefs();
        if (!currentPrefs) return;
        currentPrefs.hud = v === 'on';
        save();
        refreshHud();
      },
    );
    if (getHost()?.platform === 'windows') {
      const cadBtn = el('button', t('panel.sendCad'), 'panelActionBtn');
      cadBtn.type = 'button';
      cadBtn.onclick = () => {
        input?.sendSas?.();
        closePanel();
      };
      content.append(cadBtn);
    }
    const details = el('details');
    const summary = el('summary', t('panel.advanced'));
    details.append(summary);
    const readings = el('dl', null, 'readings');
    function reading(label) {
      const value = el('dd', 'Waiting for media…');
      readings.append(el('dt', label), value);
      return value;
    }
    const sender = reading('Host Encoder');
    const receiver = reading('Browser Decoder');
    const network = reading('Connection');
    const relayFixRow = el('dd', null, 'relay-fix-row');
    relayFixRow.hidden = true;
    const relayFixBtn = el('button', t('panel.relayFixAction'), 'relay-fix-btn');
    relayFixBtn.type = 'button';
    let relayCopyTimer = null;
    relayFixBtn.onclick = async () => {
      const path = formatNetworkPath(lastNetworkPath) || 'DERP';
      const detail = lastRttText ? ' (' + lastRttText + ')' : '';
      const host = getHost().name || 'this host';
      const prompt = t('panel.relayFixPrompt', { path, detail, host });
      try {
        await navigator.clipboard.writeText(prompt);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = prompt;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.append(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      relayFixBtn.textContent = t('panel.relayFixCopied');
      clearTimeout(relayCopyTimer);
      relayCopyTimer = setTimeout(() => {
        relayFixBtn.textContent = t('panel.relayFixAction');
      }, 1800);
    };
    relayFixRow.append(relayFixBtn);
    readings.append(relayFixRow);
    details.append(readings);
    content.append(details);
    let previousSession, previousSender, previousReceiver, sampling;
    let lastNetworkPath = '';
    let lastRttText = '';
    let lastMbpsText = '';
    const renderNetwork = () => {
      network.textContent = join(formatNetworkPath(lastNetworkPath), lastRttText, lastMbpsText) || 'Waiting for network…';
      relayFixRow.hidden = !lastNetworkPath.startsWith('relay:');
    };
    const join = (...values) => values.filter(Boolean).join(' · ');
    const isVisible = (session) =>
      document.visibilityState === 'visible' &&
      session === getCurrent() &&
      panel.open &&
      details.open &&
      details.isConnected;

    function mediaReadout(record, implementation, efficient, timeKey, frameKey, previous) {
      const count = record[frameKey] - (previous?.[frameKey] ?? 0);
      const seconds = record[timeKey] - (previous?.[timeKey] ?? 0);
      return join(
        record[implementation],
        record[efficient] === true && 'HW',
        record.frameWidth && record.frameHeight && record.frameWidth + ' × ' + record.frameHeight,
        Number.isFinite(record.framesPerSecond) && Math.round(record.framesPerSecond) + ' fps',
        count > 0 && seconds >= 0 && `${((seconds * 1000) / count).toFixed(1)} ms/f`,
      );
    }
    async function readSender(session) {
      const record = await api('/api/sessions/' + encodeURIComponent(session.id) + '/stats');
      if (!isVisible(session)) return;
      sender.textContent =
        mediaReadout(
          record,
          'encoderImplementation',
          'powerEfficientEncoder',
          'totalEncodeTime',
          'framesEncoded',
          previousSender,
        ) || 'Waiting for encoder…';
      lastNetworkPath = record.networkPath || '';
      renderNetwork();
      previousSender = record;
    }
    async function readReceiver(session) {
      const report = await session.pc.getStats();
      if (session !== getCurrent() || !panel.open || !details.isConnected) return;
      const inbound = [...report.values()].find(
        (r) => r.type === 'inbound-rtp' && r.kind === 'video',
      );
      if (!inbound) return;
      const codec = report.get(inbound.codecId)?.mimeType?.split('/')[1];
      if (!details.open) return;
      const pair = report.get(report.get(inbound.transportId)?.selectedCandidatePairId);
      const dt = previousReceiver ? (inbound.timestamp - previousReceiver.timestamp) / 1000 : 0;
      const bits = (inbound.bytesReceived - previousReceiver?.bytesReceived) * 8;
      receiver.textContent = join(
        codec,
        mediaReadout(
          inbound,
          'decoderImplementation',
          'powerEfficientDecoder',
          'totalDecodeTime',
          'framesDecoded',
          previousReceiver,
        ),
        Number.isFinite(inbound.framesDropped) && `dropped ${inbound.framesDropped}`,
      );
      lastRttText = Number.isFinite(pair?.currentRoundTripTime)
        ? `${Math.round(pair.currentRoundTripTime * 1000)} ms RTT`
        : '';
      lastMbpsText = dt > 0 && bits >= 0 ? (bits / 1e6 / dt).toFixed(1) + ' Mbps' : '';
      renderNetwork();
      previousReceiver = inbound;
    }
    async function sample() {
      const session = getCurrent();
      if (sampling || !session?.id || session.pc.connectionState !== 'connected' || !isVisible(session)) return;
      if (session !== previousSession) {
        previousSession = session;
        previousReceiver = previousSender = null;
        lastNetworkPath = lastRttText = lastMbpsText = '';
      }
      sampling = true;
      const results = await Promise.allSettled([readSender(session), readReceiver(session)]);
      if (isVisible(session)) {
        for (const [i, result] of results.entries()) {
          if (result.status === 'rejected')
            [sender, receiver][i].textContent = result.reason?.message || String(result.reason);
        }
      }
      sampling = false;
    }
    details.ontoggle = () => {
      clearInterval(statTimer);
      if (!details.open) return;
      sample();
      statTimer = setInterval(sample, 1000);
    };
    const current = getCurrent();
    if (current) readReceiver(current).catch((error) => (receiver.textContent = error.message));
  };

  return { closePanel, openDisplayPanel, refreshUpdate, maybePromptUpdate, setDataSaver };
}
