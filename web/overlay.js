import { api, readStorage, removeStorage, writeStorage } from './api.js';
import { getLanguage, localizeError, onLanguageChange, t } from './i18n.js';
import { formatNetworkPath } from './panels.js';

export const $ = (id) => document.getElementById(id);

export function syncHdrComposition(session, stats) {
  if (!/\bAndroid\b/i.test(navigator.userAgent || '')) return;
  if (stats && stats.framesEncoded > 0) session.streamHdr = stats.hdr === true;
  const state = session?.pc.connectionState;
  const hdr = session?.streamHdr ?? session?.preferHdr;
  $('screen').classList.toggle('hdr-gpu', Boolean(hdr) && state !== 'disconnected' && state !== 'failed');
}

const redactToken = (s) => String(s ?? '').replace(/\btoken=[^\s&'"`,;)\]]+/gi, 'token=<redacted>');

async function copyTextToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch {}
  ta.remove();
  return ok;
}

const TOUCH_CURSORS = {
  default: {
    cx: 3.8, cy: 2.3,
    svg: '<path d="M4 2.5L4 19.2L8.4 14.9L11.6 21.4L14.2 20.1L11 13.7L17.2 13.7Z" fill="#111114" stroke="#ffffff" stroke-width="1.65" stroke-linejoin="round"/>',
  },
  pointer: {
    cx: 9.2, cy: 2.2,
    svg: '<path d="M8.2 11.2V3.3a1.45 1.45 0 0 1 2.9 0v5.1h.6a1.35 1.35 0 0 1 2.4.7h.5a1.35 1.35 0 0 1 2.3.8h.3a1.35 1.35 0 0 1 2.3 1v3.7c0 3.7-2.4 6.2-5.9 6.2H11c-2.1 0-3.7-1-4.8-2.9l-2.3-3.8a1.45 1.45 0 0 1 2.4-1.6l1.9 2.2Z" fill="#ffffff" stroke="#111114" stroke-width="1.2" stroke-linejoin="round"/><path d="M11.3 9.2v2.9M14.1 9.8v2.5M16.9 10.6v2" fill="none" stroke="#111114" stroke-width="0.95" stroke-linecap="round"/>',
  },
  text: {
    cx: 12, cy: 12,
    svg: '<path d="M9 4h6M9 20h6M12 4v16" fill="none" stroke="#ffffff" stroke-width="3.4" stroke-linecap="round"/><path d="M9 4h6M9 20h6M12 4v16" fill="none" stroke="#111114" stroke-width="1.6" stroke-linecap="round"/>',
  },
  grab: {
    cx: 12, cy: 11,
    svg: '<path d="M7.8 11.8V6.1a1.35 1.35 0 0 1 2.7 0v3.7h.3V4.9a1.35 1.35 0 0 1 2.7 0v4.9h.3V5.8a1.35 1.35 0 0 1 2.7 0v4.4h.3V7.6a1.35 1.35 0 0 1 2.6 0v6.6c0 3.5-2.3 6-5.8 6h-2.4c-2.1 0-3.7-1-4.8-2.8l-1.9-3.1a1.4 1.4 0 0 1 2.3-1.6l1 1.3Z" fill="#ffffff" stroke="#111114" stroke-width="1.15" stroke-linejoin="round"/><path d="M10.6 9.8v2.4M13.6 9.8v2.4M16.6 10.2v2.2" fill="none" stroke="#111114" stroke-width="0.9" stroke-linecap="round"/>',
  },
  grabbing: {
    cx: 12, cy: 12,
    svg: '<path d="M7.5 11.4V9.3a1.35 1.35 0 0 1 2.7 0v-.5a1.35 1.35 0 0 1 2.7 0v.2a1.35 1.35 0 0 1 2.7 0v.6a1.35 1.35 0 0 1 2.6 0v4.8c0 3.2-2.2 5.4-5.5 5.4h-2.4c-2.1 0-3.6-1-4.6-2.7l-1.3-2.3a1.35 1.35 0 0 1 2.3-1.4l.8 1Z" fill="#ffffff" stroke="#111114" stroke-width="1.15" stroke-linejoin="round"/><path d="M10.3 9.8v2.2M13 9.8v2.2M15.7 10.2v2" fill="none" stroke="#111114" stroke-width="0.9" stroke-linecap="round"/>',
  },
  'ew-resize': {
    cx: 12, cy: 12,
    svg: '<path d="M3 12l4-3.5V11h10V8.5L21 12l-4 3.5V13H7v2.5Z" fill="#111114" stroke="#ffffff" stroke-width="1.4" stroke-linejoin="round"/>',
  },
  'ns-resize': {
    cx: 12, cy: 12,
    svg: '<path d="M12 3l3.5 4H13v10h2.5L12 21l-3.5-4H11V7H8.5Z" fill="#111114" stroke="#ffffff" stroke-width="1.4" stroke-linejoin="round"/>',
  },
  'nwse-resize': {
    cx: 12, cy: 12,
    svg: '<g transform="rotate(45 12 12)"><path d="M3 12l4-3.5V11h10V8.5L21 12l-4 3.5V13H7v2.5Z" fill="#111114" stroke="#ffffff" stroke-width="1.4" stroke-linejoin="round"/></g>',
  },
  'nesw-resize': {
    cx: 12, cy: 12,
    svg: '<g transform="rotate(-45 12 12)"><path d="M3 12l4-3.5V11h10V8.5L21 12l-4 3.5V13H7v2.5Z" fill="#111114" stroke="#ffffff" stroke-width="1.4" stroke-linejoin="round"/></g>',
  },
  move: {
    cx: 12, cy: 12,
    svg: '<path d="M12 2.5l3 3.2h-2v4.3h4.3V8l3.2 3-3.2 3v-2H13v4.3h2L12 21.5l-3-3.2h2V14H6.7v2L3.5 13l3.2-3v2H11V5.7H9Z" fill="#111114" stroke="#ffffff" stroke-width="1.25" stroke-linejoin="round"/>',
  },
  crosshair: {
    cx: 12, cy: 12,
    svg: '<path d="M12 4v16M4 12h16" stroke="#ffffff" stroke-width="3.2" stroke-linecap="round"/><path d="M12 4v16M4 12h16" stroke="#111114" stroke-width="1.5" stroke-linecap="round"/>',
  },
  'not-allowed': {
    cx: 12, cy: 12,
    svg: '<circle cx="12" cy="12" r="7.5" fill="rgba(17,17,20,0.85)" stroke="#ffffff" stroke-width="1.7"/><path d="M7.2 7.2l9.6 9.6" stroke="#f87171" stroke-width="2" stroke-linecap="round"/>',
  },
};

export function createWeakNetworkDetector({ warmupTicks = 5, requiredStreak = 4 } = {}) {
  let ticks = 0;
  let streak = 0;
  let triggered = false;
  return {
    reset() {
      ticks = 0;
      streak = 0;
      triggered = false;
    },
    sample({ rttMs = null, lossPct = 0, pktsDelta = 0, framesDroppedDelta = 0, canTrigger = true } = {}) {
      if (triggered) return { trigger: false, congested: false, streak };
      ticks++;
      if (ticks <= warmupTicks) {
        streak = 0;
        return { trigger: false, congested: false, streak: 0 };
      }
      const pkts = Number.isFinite(pktsDelta) ? pktsDelta : 0;
      const loss = Number.isFinite(lossPct) ? lossPct : 0;
      const rtt = Number.isFinite(rttMs) ? rttMs : null;
      const dropped = Number.isFinite(framesDroppedDelta) ? framesDroppedDelta : 0;
      const congested =
        (pkts >= 20 && loss >= 5) ||
        (rtt !== null && rtt >= 220 && pkts >= 10) ||
        (dropped >= 5 && pkts >= 10);
      if (congested) {
        streak++;
        if (streak >= requiredStreak) {
          if (!canTrigger) return { trigger: false, congested: true, streak };
          triggered = true;
          return { trigger: true, congested: true, streak };
        }
        return { trigger: false, congested: true, streak };
      }
      streak = 0;
      return { trigger: false, congested: false, streak: 0 };
    },
  };
}

export function resolveSlowConnectActions({
  ice = 'new',
  pkts = 0,
  decoded = 0,
  codecMime = '',
  codecPref = 'auto',
  dataSaver = false,
  canH264 = true,
} = {}) {
  const iceReady = ice === 'connected' || ice === 'completed';
  const decodeStalled = iceReady && pkts > 0 && decoded === 0;
  const isHevc = /h265|hevc/i.test(codecMime || '') || (!codecMime && codecPref === 'H265');
  const alreadyH264 = codecPref === 'H264' || /h264/i.test(codecMime || '');
  const showFallbackH264 = Boolean(decodeStalled && isHevc && canH264 && !alreadyH264);
  return {
    showDataSaver: !dataSaver && !showFallbackH264,
    showFallbackH264,
  };
}

export let hostUpdating = false;
const UPDATED_VERSION_KEY = 'tailremote-updated-version';
export let completedUpdateVersion = null;
export let receiveHostUpdate;
export let refreshHud;
export let resetHud;
export let resetWeakNetworkDetector;
export let showConnection;
export let clearSlowConnect;
export let startSlowConnectDiag;
export let showAuth;
export let showPlaybackResume;
export let clearPlaybackResume;
export let setTouchCursorShape;
export let resetRemoteCursor;

export function clearCompletedUpdateVersion() {
  completedUpdateVersion = null;
}

export function initOverlay({
  getHost,
  getPrefs,
  getPanels,
  getTransfer,
  getCurrent,
  getConnStates,
  getRtcStats,
  refreshRtcStats,
  recordRtcStats,
  readInboundVideoDiag,
  clearConnectOverlay,
  reveal,
  load,
}) {
  const stage = $('stage');
  const touchCursor = $('touchCursor');
  let updatePollTimer;
  let updatePollGeneration = 0;
  let hudTimer;
  let hudPrev = null;
  let hudPath = '';

  let hudPathFetchedAt = 0;
  const weakNet = createWeakNetworkDetector();
  let weakNetSession = null;
  let lastAIDiag = null;
  let aiCopyResetTimer = null;
  let slowConnectTimer;
  let slowConnectPoll;
  let onPlaybackResume = null;
  let connectionShowSeq = 0;
  let activeTouchCursorShape = 'default';

  completedUpdateVersion = readStorage('sessionStorage', UPDATED_VERSION_KEY);
  removeStorage('sessionStorage', UPDATED_VERSION_KEY);

  receiveHostUpdate = (update) => {
    const panels = getPanels();
    panels.refreshUpdate(update);
    if (hostUpdating && ['error', 'available', 'idle'].includes(update?.state)) {
      hostUpdating = false;
      ++updatePollGeneration;
      clearTimeout(updatePollTimer);
      removeStorage('sessionStorage', UPDATED_VERSION_KEY);
      completedUpdateVersion = null;
      const session = getCurrent();
      if (session?.pc.connectionState === 'connected') {
        $('connection').classList.remove('blocked');
        $('connection').hidden = true;
        $('connectionSub').hidden = true;
        session.armFirstFrameWatchdog?.();
      } else showConnection(update.error ? localizeError(update.error) : t('update.failed'), true, {
        context: 'Host update',
        error: update.error || 'Update failed',
      });
      if (update.state === 'error') getTransfer().showToast(update.error ? localizeError(update.error) : t('update.failed'), 5000);
      panels.maybePromptUpdate?.();
      return;
    }
    if (update?.state !== 'installing' || hostUpdating) return;
    panels.closePanel();
    writeStorage('sessionStorage', UPDATED_VERSION_KEY, update.available || '');
    showConnection(t('update.reconnectingTitle', { version: update.available || '' }));
    hostUpdating = true;
    $('connectionSub').textContent = t('update.reconnectingSub');
    $('connectionSub').hidden = false;
    const expectedVersion = update.available;
    const pollGeneration = ++updatePollGeneration;
    const deadline = Date.now() + 45000;
    const poll = async () => {
      if (!hostUpdating || pollGeneration !== updatePollGeneration) return;
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        hostUpdating = false;
        showConnection(t('conn.lost'), true, {
          context: 'Host update reconnect',
          error: 'Timed out waiting for host after update',
        });
        return;
      }
      try {
        const response = await fetch('/api/status', { cache: 'no-store', signal: AbortSignal.timeout(Math.min(remaining, 2000)) });
        if (!hostUpdating || pollGeneration !== updatePollGeneration) return;
        if (response.ok) {
          const status = await response.json();
          if (!hostUpdating || pollGeneration !== updatePollGeneration) return;
          if (expectedVersion && status.update?.current === expectedVersion) {
            location.reload();
            return;
          }
          receiveHostUpdate(status.update);
        }
      } catch {}
      if (hostUpdating && pollGeneration === updatePollGeneration) {
        updatePollTimer = setTimeout(poll, Math.min(350, Math.max(0, deadline - Date.now())));
      }
    };
    updatePollTimer = setTimeout(poll, 400);
  };

  function setRevealNetState(state) {
    const bar = $('revealBar');
    if (!bar) return;
    if (!state || state === 'ok') delete bar.dataset.net;
    else bar.dataset.net = state;
  }

  function setRevealRelayState(path) {
    const bar = $('revealBar');
    if (!bar) return;
    const isRelay = typeof path === 'string' && path.startsWith('relay:');
    if (isRelay) {
      bar.dataset.relay = 'true';
      bar.title = t('toolbar.showControls') + ' (' + formatNetworkPath(path) + ')';
    } else {
      delete bar.dataset.relay;
      bar.title = t('toolbar.showControls');
    }
  }

  resetWeakNetworkDetector = () => {
    weakNet.reset();
    weakNetSession = getCurrent() || null;
  };

  let hudGeneration = 0;
  resetHud = () => {
    ++hudGeneration;
    hudPrev = null;
    hudPath = '';
    hudPathFetchedAt = 0;
    const current = getCurrent();
    if (current) current.hdr = false;
    $('statsHudText').textContent = t('hud.connecting');
    $('statsHudDot').className = 'hudDot';
  };

  refreshHud = () => {
    clearInterval(hudTimer);
    resetHud();
    const hud = $('statsHud');
    const showHud = Boolean(getPrefs()?.hud);
    hud.hidden = !showHud;
    if (showHud) {
      $('statsHudText').textContent = t('hud.connecting');
      $('statsHudDot').className = 'hudDot';
    }
    const sampleHud = async () => {
      if (document.visibilityState !== 'visible') return;
      const generation = hudGeneration;
      const session = getCurrent();
      if (!session) {
        setRevealNetState('ok');
        setRevealRelayState('');
        hudPath = '';
        if (weakNetSession !== null) {
          weakNet.reset();
          weakNetSession = null;
        }
        return;
      }
      if (session !== weakNetSession) {
        weakNet.reset();
        weakNetSession = session;
      }
      if (session.pc.connectionState === 'disconnected' || session.pc.connectionState === 'failed') {
        setRevealNetState('err');
        weakNet.reset();
        weakNetSession = null;
        return;
      }
      if (session.id && session.pc.connectionState === 'connected') {
        const nowMs = Date.now();
        if (nowMs - hudPathFetchedAt >= 5000) {
          hudPathFetchedAt = nowMs;
          api('/api/sessions/' + encodeURIComponent(session.id) + '/stats')
            .then((rec) => {
              if (generation !== hudGeneration || getCurrent() !== session) return;
              if (rec.framesEncoded === 0) hudPathFetchedAt = 0;
              session.hdr = rec.hdr === true;
              syncHdrComposition(session, rec);
              hudPath = rec.networkPath || '';
              setRevealRelayState(hudPath);
            })
            .catch(() => {});
        }
      }
      try {
        const report = await session.pc.getStats();
        if (generation !== hudGeneration || session !== getCurrent()) return;
        recordRtcStats?.(report, session.pc);
        let videoIn, codec, selectedPairId, fallbackPair;
        for (const s of report.values()) {
          if (s.type === 'inbound-rtp' && s.kind === 'video') videoIn = s;
          else if (s.type === 'transport' && s.selectedCandidatePairId) selectedPairId = s.selectedCandidatePairId;
          else if (s.type === 'candidate-pair' && (s.selected || (!fallbackPair && s.nominated && s.state === 'succeeded'))) fallbackPair = s;
        }
        const pair = (selectedPairId && report.get?.(selectedPairId)) || fallbackPair;
        if (videoIn?.codecId) codec = report.get(videoIn.codecId);
        if (!videoIn) return;
        const now = videoIn.timestamp;
        const bytes = videoIn.bytesReceived ?? 0;
        const recv = videoIn.packetsReceived ?? 0;
        const lost = videoIn.packetsLost ?? 0;
        const dropped = videoIn.framesDropped ?? 0;
        let mbps = null, lossPct = 0, pktsDelta = 0, framesDroppedDelta = 0, hasDelta = false;
        if (hudPrev && hudPrev.session === session && now > hudPrev.now) {
          hasDelta = true;
          const dt = (now - hudPrev.now) / 1000;
          mbps = ((bytes - hudPrev.bytes) * 8) / (dt * 1e6);
          const dRecv = Math.max(0, recv - hudPrev.recv);
          const dLost = Math.max(0, lost - hudPrev.lost);
          pktsDelta = dRecv + dLost;
          lossPct = pktsDelta > 0 ? (dLost * 100) / pktsDelta : 0;
          framesDroppedDelta = Math.max(0, dropped - hudPrev.dropped);
        }
        hudPrev = { session, now, bytes, recv, lost, dropped };
        const fps = Number.isFinite(videoIn.framesPerSecond) ? Math.round(videoIn.framesPerSecond) : null;
        const rtt = Number.isFinite(pair?.currentRoundTripTime) ? Math.round(pair.currentRoundTripTime * 1000) : null;
        const barState =
          (rtt !== null && rtt >= 260) || lossPct >= 4
            ? 'err'
            : (rtt !== null && rtt >= 120) || lossPct >= 1
              ? 'warn'
              : 'ok';
        setRevealNetState(barState);
        if (hasDelta && session.pc.connectionState === 'connected') {
          const prefs = getPrefs();
          const transfer = getTransfer?.();
          const canShow = Boolean(prefs && transfer && !transfer.hasActionToast?.());
          const check = weakNet.sample({
            rttMs: rtt,
            lossPct,
            pktsDelta,
            framesDroppedDelta,
            canTrigger: canShow,
          });
          if (check.trigger) {
            if (!prefs.dataSaver) {
              transfer.showToast(t('net.slowHint'), {
                actionLabel: t('panel.dataSaver'),
                onAction: () => {
                  getPanels()?.setDataSaver?.(true);
                  transfer.hideToast?.();
                },
                autoHideMs: 12000,
              });
            } else {
              transfer.showToast(t('net.slowHintCheckRelay'), { autoHideMs: 10000 });
            }
          }
        }
        if (!getPrefs()?.hud) return;
        const relayLabel =
          hudPath.startsWith('relay:') || hudPath === 'peer-relay'
            ? formatNetworkPath(hudPath)
            : null;
        const host = getHost();
        const name = codec?.mimeType?.split('/')[1]?.toUpperCase();
        const parts = [
          /^(H\.?265|HEVC)$/.test(name) ? (session.hdr ? 'H.265 HDR' : 'H.265') : name,
          host && !host.supportsQualityMode ? 'TailVision off' : null,
          fps !== null ? fps + ' fps' : null,
          rtt !== null ? rtt + ' ms' : null,
          relayLabel,
          mbps !== null ? mbps.toFixed(1) + ' Mbps' : null,
          lossPct >= 0.1 ? t('hud.loss', { pct: lossPct.toFixed(1) }) : t('hud.loss', { pct: '0' }),
        ].filter(Boolean);
        $('statsHudText').textContent = parts.join(' · ') || t('hud.waiting');
        const state =
          (rtt !== null && rtt >= 100) || lossPct >= 3
            ? 'err'
            : (rtt !== null && rtt >= 40) || lossPct >= 1
              ? 'warn'
              : 'ok';
        $('statsHudDot').className = 'hudDot ' + state;
      } catch {
        // Ignore transient stats errors while reconnecting.
      }
    };
    if (document.visibilityState !== 'visible') return;
    sampleHud();
    hudTimer = setInterval(sampleHud, 1000);
  };

  function buildAIPrompt(diag, rtcStats = null) {
    const lang = getLanguage();
    const isZh = lang === 'zh-Hans' || lang === 'zh-Hant';
    const host = getHost();
    const prefs = getPrefs();
    const platform = `Web Viewer (${navigator.userAgent})`;
    const version = (host?.update?.current || host?.version || 'unknown') + (host?.update?.beta ? '-beta' : '');
    const ctx = redactToken(diag.context || 'Web Viewer');
    const err = redactToken(diag.error || 'Unknown error');
    const session = getCurrent();
    const { ice, conn } = getConnStates();
    const statusParts = [
      `url=${redactToken(location.href)}`,
      `hostPlatform=${host?.platform || 'unknown'}`,
      `ice=${session?.pc?.iceConnectionState || ice}`,
      `conn=${session?.pc?.connectionState || conn}`,
    ];
    if (prefs) statusParts.push(`codec=${prefs.codec}, fps=${prefs.fps}, mode=${prefs.dataSaver ? 'dataSaver' : 'auto'}`);
    if (host?.networkPath) statusParts.push(`path=${host.networkPath}`);
    if (host?.virtualDisplayDriverDisabled) statusParts.push('vdd=disabled');
    if (rtcStats) statusParts.push(rtcStats);
    const status = redactToken(statusParts.join(', '));
    if (isZh) {
      return `参考 https://tailremote.com/SKILL.md 排查以下问题：\n平台: ${platform}\n版本: ${version}\n场景: ${ctx}\n错误: ${err}\n状态: ${status}`;
    }
    return `Troubleshoot this issue using https://tailremote.com/SKILL.md:\nPlatform: ${platform}\nVersion: ${version}\nContext: ${ctx}\nError: ${err}\nStatus: ${status}`;
  }

  const clearPlaybackResume = () => {
    const hadResume = Boolean(onPlaybackResume) || $('connection').classList.contains('resume-needed');
    onPlaybackResume = null;
    $('connection').classList.remove('resume-needed');
    $('resumeVideo').hidden = true;
    return hadResume;
  };

  showConnection = (title, failed = false, aiDiag = null) => {
    if (hostUpdating) return;
    const seq = ++connectionShowSeq;
    clearPlaybackResume();
    $('connectionSub').hidden = true;
    clearConnectOverlay();
    $('connection').hidden = false;
    $('connection').classList.remove('blocked');
    $('connection').classList.toggle('failed', failed);
    $('connectionTitle').textContent = title;
    $('authForm').hidden = true;
    $('authError').hidden = true;
    $('switchDirection').hidden = true;
    $('keepDirection').hidden = true;
    $('addVirtualButton').hidden = true;
    $('dataSaverButton').hidden = true;
    $('fallbackH264Button').hidden = true;
    $('reconnect').hidden = !failed;
    const copyBtn = $('copyForAI');
    clearTimeout(aiCopyResetTimer);
    aiCopyResetTimer = null;
    copyBtn.classList.remove('copied');
    copyBtn.textContent = t('ai.copy');
    if (failed && aiDiag) {
      lastAIDiag = aiDiag;
      copyBtn.hidden = false;
      void refreshRtcStats?.();
    } else {
      lastAIDiag = null;
      copyBtn.hidden = true;
    }
    if (failed) clearSlowConnect();
    reveal();
  };

  const showPlaybackResume = (onResume) => {
    if (hostUpdating) return;
    clearSlowConnect();
    clearConnectOverlay();
    if ($('connection').classList.contains('resume-needed') && !$('connection').hidden) {
      onPlaybackResume = onResume;
      return;
    }
    showConnection(t('conn.resumeTitle'), false);
    onPlaybackResume = onResume;
    $('connection').classList.add('resume-needed');
    $('connectionSub').textContent = t('conn.resumeSub');
    $('connectionSub').hidden = false;
    $('resumeVideo').hidden = false;
  };

  const triggerPlaybackResume = () => {
    const resume = onPlaybackResume;
    if (!resume) return;
    const host = getHost();
    showConnection(host?.name ? t('conn.connectingTo', { name: host.name }) : t('conn.connecting'), false);
    resume();
  };

  clearSlowConnect = () => {
    clearTimeout(slowConnectTimer);
    clearInterval(slowConnectPoll);
    slowConnectTimer = null;
    slowConnectPoll = null;
    $('dataSaverButton').hidden = true;
    $('fallbackH264Button').hidden = true;
  };

  startSlowConnectDiag = (session) => {
    clearSlowConnect();
    const isStale = () => (
      hostUpdating ||
      getCurrent() !== session ||
      $('connection').hidden ||
      $('connection').classList.contains('failed') ||
      Boolean(onPlaybackResume)
    );
    const updateDiag = async () => {
      if (isStale()) {
        clearSlowConnect();
        return;
      }
      const ice = session.pc.iceConnectionState || 'new';
      const diag = await readInboundVideoDiag?.(session.pc);
      const pkts = diag?.packetsReceived || 0;
      const decoded = diag?.framesDecoded || 0;
      const codecMime = diag?.codec || '';
      if (isStale()) return;
      if ((ice === 'connected' || ice === 'completed') && decoded > 0 && $('screen')?.paused && !session.isPlayInFlight?.()) {
        session.resumeVideo?.();
        if (isStale()) return;
      }
      const sub = $('connectionSub');
      if (ice !== 'connected' && ice !== 'completed') {
        sub.textContent = t('conn.diagIce');
      } else if (pkts === 0) {
        sub.textContent = t('conn.diagNoVideo');
      } else {
        sub.textContent = t('conn.diagDecode');
      }
      sub.hidden = false;
      const host = getHost();
      const prefs = getPrefs();
      const hostCodecs = Array.isArray(host?.codecs) ? host.codecs : [];
      const canH264 = hostCodecs.length === 0 || hostCodecs.includes('H264');
      const actions = prefs
        ? resolveSlowConnectActions({
            ice,
            pkts,
            decoded,
            codecMime,
            codecPref: prefs.codec,
            dataSaver: prefs.dataSaver,
            canH264,
          })
        : { showDataSaver: false, showFallbackH264: false };
      $('dataSaverButton').hidden = !actions.showDataSaver;
      $('fallbackH264Button').hidden = !actions.showFallbackH264;
      if (actions.showFallbackH264) {
        lastAIDiag = { context: 'WebRTC video stream', error: 'HEVC video received but no frames decoded' };
        $('copyForAI').hidden = false;
      }
    };
    slowConnectTimer = setTimeout(() => {
      slowConnectTimer = null;
      updateDiag();
      slowConnectPoll = setInterval(updateDiag, 1000);
    }, 4000);
  };

  const authForm = $('authForm');
  const authCells = [...(authForm.querySelectorAll?.('.authCode input') ?? [])];
  let authPending = false;
  let authComposing = false;
  let legacyToken = '';
  const authReady = () => authForm.classList.toggle('pending', authPending);
  const connectionEl = $('connection');
  const syncAuthViewport = () => {
    const vv = window.visualViewport;
    const cardEl = connectionEl?.querySelector?.('.connectionCard');
    if (!vv || !cardEl || connectionEl.hidden || authForm.hidden) {
      connectionEl?.style.removeProperty('--auth-lift');
      return;
    }
    const card = cardEl.getBoundingClientRect();
    const currentLift = parseFloat(connectionEl.style.getPropertyValue('--auth-lift')) || 0;
    const top = vv.offsetTop + Math.max(8, (vv.height - card.height) / 2);
    const lift = top - card.top + currentLift;
    connectionEl.style.setProperty('--auth-lift', lift + 'px');
  };
  window.addEventListener('resize', syncAuthViewport);
  window.visualViewport?.addEventListener('resize', syncAuthViewport);
  window.visualViewport?.addEventListener('scroll', syncAuthViewport);
  if (typeof MutationObserver === 'function' && connectionEl) {
    new MutationObserver(syncAuthViewport).observe(connectionEl, {
      attributes: true, attributeFilter: ['hidden'], subtree: true,
    });
  }
  const canSubmitAuth = () => !authPending && (Boolean(legacyToken) || authCells.every(cell => cell.value));
  const editAuth = () => {
    legacyToken = '';
    authForm.classList.remove('invalid');
    $('authError').hidden = true;
    for (const cell of authCells) cell.removeAttribute('aria-invalid');
  };
  const fillAuth = (text, index) => {
    editAuth();
    const raw = text.trim();
    if (/^[a-f0-9]{7,}$/i.test(raw)) legacyToken = raw;
    const code = raw.replace(/[\s-]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length >= 6) index = 0;
    const chars = code.slice(0, 6 - index);
    for (let i = 0; i < chars.length; i++) authCells[index + i].value = chars[i];
    if (!chars.length) authCells[index].value = '';
    authCells[Math.min(index + chars.length, 5)].focus();
    authReady();
    if (canSubmitAuth()) authForm.requestSubmit();
  };
  authCells.forEach((cell, index) => {
    cell.onfocus = () => cell.select();
    cell.addEventListener('compositionstart', () => { authComposing = true; });
    cell.addEventListener('compositionend', () => { authComposing = false; fillAuth(cell.value, index); });
    cell.oninput = event => {
      if (!authComposing && !event.isComposing) fillAuth(event.data || cell.value, index);
    };
    cell.onpaste = event => {
      event.preventDefault();
      fillAuth(event.clipboardData.getData('text'), index);
    };
    cell.onkeydown = event => {
      if (authComposing || event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Backspace') {
        event.preventDefault();
        editAuth();
        const target = cell.value ? index : Math.max(index - 1, 0);
        authCells[target].value = '';
        authCells[target].focus();
        authReady();
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        authCells[Math.max(0, Math.min(5, index + (event.key === 'ArrowLeft' ? -1 : 1)))].focus();
      }
    };
  });
  showAuth = (invalid = false) => {
    showConnection(t('conn.authPlaceholder'));
    $('reconnect').hidden = true;
    authForm.reset();
    legacyToken = '';
    authForm.hidden = false;
    $('authError').textContent = '';
    $('authError').hidden = true;
    authForm.classList.toggle('invalid', Boolean(invalid));
    for (const cell of authCells) cell.setAttribute('aria-invalid', String(Boolean(invalid)));
    authReady();
    setTimeout(() => authCells[0].focus(), 0);
  };
  setTouchCursorShape = (shape) => {
    if (!touchCursor) return;
    if (shape === 'none') {
      activeTouchCursorShape = 'none';
      touchCursor.style.display = 'none';
      return;
    }
    touchCursor.style.display = '';
    if (shape === 'col-resize') shape = 'ew-resize';
    if (shape === 'row-resize') shape = 'ns-resize';
    const key = TOUCH_CURSORS[shape] ? shape : 'default';
    if (key === activeTouchCursorShape) return;
    activeTouchCursorShape = key;
    const spec = TOUCH_CURSORS[key];
    const svg = touchCursor.querySelector('svg');
    if (!svg) return;
    touchCursor.style.setProperty('--cx', spec.cx + 'px');
    touchCursor.style.setProperty('--cy', spec.cy + 'px');
    svg.innerHTML = spec.svg;
  };

  resetRemoteCursor = () => {
    stage.classList.remove('cursor-embedded');
    stage.style.cursor = '';
    setTouchCursorShape('default');
  };

  onLanguageChange(() => { if (!authForm.hidden) $('connectionTitle').textContent = t('conn.authPlaceholder'); });
  authForm.onsubmit = async (event) => {
    event.preventDefault();
    if (authPending || (!legacyToken && !authCells.every(cell => cell.value))) return;
    const token = legacyToken || authCells.map(cell => cell.value).join('');
    authPending = true;
    authReady();
    try {
      await api('/api/auth', 'POST', { token });
      authForm.reset();
      legacyToken = '';
      showConnection(t('conn.connecting'));
      await load();
    } catch {
      showAuth(true);
    } finally {
      authPending = false;
      authReady();
    }
  };

  $('connection').addEventListener?.('click', (e) => {
    if (!onPlaybackResume || e.target.closest?.('button:not(#resumeVideo), a, input, form')) return;
    triggerPlaybackResume();
  });

  $('copyForAI').onclick = async () => {
    const diag = lastAIDiag;
    if (!diag) return;
    const prompt = buildAIPrompt(diag, getRtcStats?.());
    const ok = await copyTextToClipboard(prompt);
    if (!ok) return;
    const btn = $('copyForAI');
    btn.textContent = t('ai.copied');
    btn.classList.add('copied');
    clearTimeout(aiCopyResetTimer);
    aiCopyResetTimer = setTimeout(() => {
      aiCopyResetTimer = null;
      btn.textContent = t('ai.copy');
      btn.classList.remove('copied');
    }, 2000);
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') {
      clearInterval(hudTimer);
      hudTimer = null;
      return;
    }
    if (getPrefs()) refreshHud();
  });

  return {
    get hostUpdating() {
      return hostUpdating;
    },
    get completedUpdateVersion() {
      return completedUpdateVersion;
    },
    clearCompletedUpdateVersion,
    receiveHostUpdate,
    refreshHud,
    resetHud,
    resetWeakNetworkDetector,
    showConnection,
    showPlaybackResume,
    clearPlaybackResume,
    clearSlowConnect,
    startSlowConnectDiag,
    showAuth,
  };
}
