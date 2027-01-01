import { createJitterBufferController, hasMain10HEVC, setViewerOffer, shouldPreferHdr, sortVideoCodecs, supportsEfficientHEVC } from './codec.js';
import { createPlaybackController } from './playback.js';
import { api, getClientId } from './api.js';
import { resolveOfferMaxSize } from './display-mode.js';
import { t } from './i18n.js';
import { inputSender } from './input.js';
import {
  $,
  clearCompletedUpdateVersion,
  clearSlowConnect,
  completedUpdateVersion,
  hostUpdating,
  receiveHostUpdate,
  resetHud,
  resetRemoteCursor,
  syncHdrComposition,
  resolveSlowConnectActions,
  setTouchCursorShape,
  showAuth,
  showConnection,
  showPlaybackResume,
  startSlowConnectDiag,
} from './overlay.js';
import { createPresentationWatchdog } from './presentation-watchdog.js';

const AUTO_RECONNECT_DELAYS = [250, 500, 1000, 2000, 3500, 5000];
const AUTO_RECONNECT_STEADY_DELAY_MS = 5000;
const AUTO_RECONNECT_MAX_MS = 120000;
const ALLOWED_CURSOR_SHAPES = new Set([
  'default', 'none', 'text', 'pointer', 'ew-resize', 'ns-resize', 'nwse-resize',
  'nesw-resize', 'move', 'wait', 'progress', 'crosshair', 'not-allowed', 'grab', 'grabbing',
  'zoom-in', 'zoom-out', 'context-menu', 'copy', 'alias', 'col-resize', 'row-resize',
]);

export function codecName(name) {
  return String(name)
    .replace(/^video\//i, '')
    .replaceAll('.', '')
    .toUpperCase();
}

export function summarizeRtcStats(stats) {
  if (!stats) return null;
  let rxBytes = 0;
  let decFrames = 0;
  let selectedPairId = null;
  let bestPair = null;
  let bestRank = -1;
  const local = new Set();
  const remote = new Set();
  const pairRank = (p) => {
    if (p.selected) return 6;
    if (p.nominated && p.state === 'succeeded') return 5;
    if (p.state === 'succeeded') return 4;
    if (p.nominated) return 3;
    if (p.state === 'in-progress') return 2;
    if (p.state === 'failed') return 1;
    return 0;
  };
  for (const r of stats.values()) {
    if (r.type === 'inbound-rtp' && (r.kind === 'video' || r.mediaType === 'video')) {
      rxBytes = Number(r.bytesReceived || 0);
      decFrames = Number(r.framesDecoded || 0);
    } else if (r.type === 'transport' && r.selectedCandidatePairId) {
      selectedPairId = r.selectedCandidatePairId;
    } else if (r.type === 'candidate-pair') {
      const rank = pairRank(r);
      if (rank > bestRank) {
        bestRank = rank;
        bestPair = r;
      }
    } else if (r.type === 'local-candidate') {
      local.add(`${r.candidateType || '?'}/${r.protocol || '?'}`);
    } else if (r.type === 'remote-candidate') {
      remote.add(`${r.candidateType || '?'}/${r.protocol || '?'}`);
    }
  }
  const pair = (selectedPairId && stats.get?.(selectedPairId)) || bestPair;
  let pairStr = 'none';
  if (pair) {
    const lc = pair.localCandidateId ? stats.get?.(pair.localCandidateId) : null;
    const rc = pair.remoteCandidateId ? stats.get?.(pair.remoteCandidateId) : null;
    const proto = lc?.protocol || rc?.protocol || '?';
    pairStr = `${pair.state || 'unknown'}(${lc?.candidateType || '?'}->${rc?.candidateType || '?'},${proto})`;
  }
  return [
    `rxBytes=${rxBytes}`,
    `decFrames=${decFrames}`,
    `pair=${pairStr}`,
    `local=${local.size ? [...local].join('+') : 'none'}`,
    `remote=${remote.size ? [...remote].join('+') : 'none'}`,
  ].join(', ');
}

export function recordRtcStats(stats, pc = current?.pc) {
  const summary = summarizeRtcStats(stats);
  if (summary && (!current || current.pc === pc)) lastRtcStats = summary;
  return summary;
}

export async function snapshotRtcStats(pc = current?.pc, timeoutMs = 250) {
  if (!pc || pc.connectionState === 'closed') return lastRtcStats;
  let timer;
  try {
    const stats = await Promise.race([
      pc.getStats(),
      new Promise((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); }),
    ]);
    return (stats ? recordRtcStats(stats, pc) : null) || lastRtcStats;
  } catch {
    return lastRtcStats;
  } finally {
    clearTimeout(timer);
  }
}

export function isHevcDecodeFailure({
  diagBefore,
  diagAfter,
  keyframeRequested,
  codecPref,
  hostSupportsH264,
  alreadyFellBack,
  streamReady,
} = {}) {
  if (!diagBefore || !diagAfter) return false;
  return (
    codecPref === 'auto' &&
    !alreadyFellBack &&
    hostSupportsH264 === true &&
    keyframeRequested === true &&
    /h265|hevc/i.test(diagAfter.codec || '') &&
    !streamReady &&
    diagAfter.framesDecoded === 0 &&
    Math.max(diagBefore.packetsLost || 0, diagAfter.packetsLost || 0) === 0 &&
    (diagAfter.framesReceived || 0) >= 2 &&
    (diagAfter.packetsReceived || 0) >= 30 &&
    (diagAfter.framesReceived || 0) - (diagBefore.framesReceived || 0) >= 2 &&
    (diagAfter.packetsReceived || 0) - (diagBefore.packetsReceived || 0) >= 15
  );
}

export function createHevcFallbackTracker() {
  let zeroDecodeSessions = 0;
  return {
    reset() {
      zeroDecodeSessions = 0;
    },
    get count() {
      return zeroDecodeSessions;
    },
    record(args) {
      zeroDecodeSessions = isHevcDecodeFailure(args) ? zeroDecodeSessions + 1 : 0;
      return zeroDecodeSessions >= 2;
    },
  };
}

export async function readInboundVideoDiag(pc) {
  try {
    const stats = await pc.getStats();
    recordRtcStats(stats, pc);
    for (const report of stats.values()) {
      if (report.type === 'inbound-rtp' && (report.kind === 'video' || report.mediaType === 'video')) {
        const codec = report.codecId ? stats.get?.(report.codecId)?.mimeType || '' : '';
        return {
          framesDecoded: typeof report.framesDecoded === 'number' ? report.framesDecoded : null,
          framesReceived: Number(report.framesReceived || 0),
          packetsReceived: Number(report.packetsReceived || 0),
          packetsLost: Number(report.packetsLost || 0),
          codec,
        };
      }
    }
  } catch {}
  return null;
}

export let current;
export let lastIceState = 'none';
export let lastConnState = 'none';
export let lastRtcStats = null;
export let clearConnectOverlay;
export let setSuppressAutoReconnect;
export let resetStartupRecovery;
export let resetHevcAutoFallback;
export let claimTab;
export let stopSession;
export let connect;
export let hdrChanged;
export let onHdrChange;
export let retireOnPageHide;

export function initSession({
  touchViewer,
  getHost,
  getDisplay,
  getPrefs,
  getOfferFps,
  refreshSound,
  scheduleHide,
  onFirstFrame,
  onVideoPlaying,
  onDisplayChange,
  onSessionReady,
  getInput,
  getTransfer,
}) {
  const video = $('screen');
  const stage = $('stage');
  const panel = $('panel');
  let version = 0;
  let connectOverlayTimer;
  let autoReconnectTimer = null;
  let disconnectTimer = null;
  let autoReconnectAttempts = 0;
  let autoReconnectStartedAt = 0;
  let pendingReconnect = false;
  let suppressAutoReconnect = false;
  let startupRecoveryAttempts = 0;
  let hevcAutoFallback = false;
  const hevcTracker = createHevcFallbackTracker();
  let foregroundWatchdog = null;

  clearConnectOverlay = () => clearTimeout(connectOverlayTimer);
  setSuppressAutoReconnect = (value) => { suppressAutoReconnect = value; };
  resetStartupRecovery = () => {
    startupRecoveryAttempts = 0;
    hevcTracker.reset();
  };
  resetHevcAutoFallback = () => {
    hevcAutoFallback = false;
    hevcTracker.reset();
  };

  function clearAutoReconnect(resetAttempts = false) {
    clearTimeout(autoReconnectTimer);
    autoReconnectTimer = null;
    clearTimeout(disconnectTimer);
    disconnectTimer = null;
    pendingReconnect = false;
    if (resetAttempts) {
      autoReconnectAttempts = 0;
      autoReconnectStartedAt = 0;
    }
  }

  function scheduleAutoReconnect(fallbackMessage) {
    if (hostUpdating || suppressAutoReconnect || !getDisplay()) return false;
    clearTimeout(autoReconnectTimer);
    autoReconnectTimer = null;
    clearTimeout(disconnectTimer);
    disconnectTimer = null;
    if (document.visibilityState !== 'visible') {
      pendingReconnect = true;
      return true;
    }
    const now = Date.now();
    if (!autoReconnectStartedAt) autoReconnectStartedAt = now;
    const delay = autoReconnectAttempts < AUTO_RECONNECT_DELAYS.length
      ? AUTO_RECONNECT_DELAYS[autoReconnectAttempts]
      : AUTO_RECONNECT_STEADY_DELAY_MS;
    if (autoReconnectAttempts > 0 && (now - autoReconnectStartedAt) + delay > AUTO_RECONNECT_MAX_MS) {
      clearAutoReconnect(true);
      showConnection(t('conn.lost'), true, {
        context: 'Web Viewer reconnect',
        error: fallbackMessage || 'Auto-reconnect exhausted',
      });
      return false;
    }
    autoReconnectAttempts++;
    const host = getHost();
    showConnection(host?.name ? t('conn.connectingTo', { name: host.name }) : t('conn.connecting'), false);
    autoReconnectTimer = setTimeout(() => {
      autoReconnectTimer = null;
      if (!hostUpdating && !suppressAutoReconnect && getDisplay()) connect();
    }, delay);
    return true;
  }

  function clearFirstFrameWatchdog(session, resetAttempts = false) {
    if (session?.firstFrameTimer) {
      clearTimeout(session.firstFrameTimer);
      session.firstFrameTimer = null;
    }
    if (resetAttempts) {
      startupRecoveryAttempts = 0;
      hevcTracker.reset();
    }
  }

  function retire(session, pageExit = false) {
    if (!session) return;
    const id = session.id;
    session.id = null;
    session.stopInputRecovery?.();
    session.stopJb?.();
    session.stopPresentationWatchdog?.();
    clearFirstFrameWatchdog(session, false);
    session.sendInput?.cancelPending?.();
    if (session === current) {
      syncHdrComposition(null);
      resetHud();
      getInput().releaseAll();
      getTransfer?.()?.resetSession?.();
    }
    session.pc.close();
    if (id) {
      const path = '/api/sessions/' + encodeURIComponent(id);
      fetch(path, { method: 'DELETE', keepalive: pageExit }).catch(() => {});
    }
  }

  stopSession = () => {
    clearSlowConnect();
    clearAutoReconnect(true);
    clearFirstFrameWatchdog(current, true);
    ++version;
    clearTimeout(connectOverlayTimer);
    retire(current);
    current = null;
    resetRemoteCursor();
    video.srcObject = null;
    $('sound').disabled = true;
  };

  retireOnPageHide = () => {
    ++version;
    retire(current, true);
    current = null;
    resetRemoteCursor();
  };

  const tabId = Math.random().toString(36).slice(2);
  const tabChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('tailremote.sessions') : null;
  claimTab = (displayId) => tabChannel?.postMessage({ type: 'claim', tabId, displayId });
  if (tabChannel) {
    tabChannel.onmessage = ({ data }) => {
      if (!data || data.type !== 'claim' || data.tabId === tabId) return;
      const display = getDisplay();
      if (!display || data.displayId !== display.id || !current) return;
      suppressAutoReconnect = true;
      clearAutoReconnect(true);
      ++version;
      retire(current);
      current = null;
      resetRemoteCursor();
      video.srcObject = null;
      $('sound').disabled = true;
      showConnection(t('conn.activeOtherTab'), true);
    };
  }

  const viewerHdr = window.matchMedia?.('(dynamic-range: high)');
  const localCodecs = typeof RTCRtpReceiver !== 'undefined'
    ? RTCRtpReceiver.getCapabilities?.('video')?.codecs || [] : [];
  let main10Probe;
  let main10 = false;
  function videoPreferences() {
    const prefs = getPrefs();
    const display = getDisplay();
    const host = getHost();
    if (!prefs || !display || !host) return null;
    const effectiveCodec = hevcAutoFallback && prefs.codec === 'auto' ? 'H264' : prefs.codec;
    const preferHdr = shouldPreferHdr(prefs.dataSaver, display, host.codecs,
      effectiveCodec, viewerHdr?.matches, main10);
    return { effectiveCodec, preferHdr };
  }

  hdrChanged = () => {
    if (!current) return false;
    const next = videoPreferences();
    return next !== null && current.preferHdr !== next.preferHdr;
  };

  onHdrChange = () => {
    if (hostUpdating || suppressAutoReconnect || !hdrChanged()) return;
    if (document.visibilityState !== 'visible') {
      pendingReconnect = true;
      return;
    }
    connect();
  };
  if (viewerHdr?.addEventListener) viewerHdr.addEventListener('change', onHdrChange);
  else viewerHdr?.addListener?.(onHdrChange);

  connect = async (switchDirection = false) => {
    suppressAutoReconnect = false;
    clearAutoReconnect(false);
    const generation = ++version;
    const hadPicture = Boolean(video.srcObject && video.videoWidth > 0 && $('connection').hidden);
    clearTimeout(connectOverlayTimer);
    retire(current);
    current = null;
    lastRtcStats = null;
    resetRemoteCursor();
    if (!hadPicture) video.srcObject = null;
    $('sound').disabled = true;
    const host = getHost();
    const display = getDisplay();
    const prefs = getPrefs();
    if (!host || !display || !prefs) return;
    if (typeof window.RTCPeerConnection !== 'function') {
      suppressAutoReconnect = true;
      clearAutoReconnect(true);
      showConnection(t('conn.noWebRTC'), true, {
        context: 'WebRTC support',
        error: 'RTCPeerConnection unavailable',
      });
      return;
    }
    claimTab(display.id);
    if (hadPicture) {
      connectOverlayTimer = setTimeout(() => {
        if (generation === version) showConnection(t('conn.connectingTo', { name: host.name }));
      }, 1500);
    } else if (completedUpdateVersion) {
      showConnection(t('update.reconnectingTitle', { version: completedUpdateVersion }));
      $('connectionSub').textContent = t('update.reconnectingSub');
      $('connectionSub').hidden = false;
    } else {
      showConnection(t('conn.connectingTo', { name: host.name }));
    }
    try {
      if (host.codecs?.includes('H265')) {
        main10Probe ??= hasMain10HEVC(localCodecs);
        main10 = await main10Probe;
        if (generation !== version) return;
      }
      const preferences = videoPreferences();
      if (!preferences) return;
      const { effectiveCodec, preferHdr } = preferences;
      const pc = new RTCPeerConnection({ iceServers: [] });
      const channel = pc.createDataChannel('input');
      channel.binaryType = 'arraybuffer';
      let inputFailed = false;
      const mouseChannel = pc.createDataChannel('mouse', { ordered: false, maxRetransmits: 0 });
      const session = {
        pc,
        isInputHealthy: () => !inputFailed && channel.readyState === 'open',
        sendInput: inputSender(channel, mouseChannel),
        sendRaw: (text) => {
          if (channel.readyState !== 'open') return false;
          channel.send(text);
          return true;
        },
        audio: prefs.audio,
        preferHdr,
        id: null,
        offerMaxSize: null,
      };
      current = session;
      const recoverInput = () => {
        if (current !== session) return;
        inputFailed = true;
        snapshotRtcStats(pc);
        scheduleAutoReconnect(t('conn.lost'));
      };
      channel.onclose = channel.onerror = recoverInput;
      session.stopInputRecovery = () => { channel.onclose = channel.onerror = null; };
      startSlowConnectDiag(session);
      const onDisplayConfigChanged = onDisplayChange(session);
      const directionSwitched = (reason = t('conn.directionSwitched')) => {
        if (current !== session) return;
        suppressAutoReconnect = true;
        clearAutoReconnect(true);
        clearFirstFrameWatchdog(session, true);
        ++version;
        current = null;
        session.stopJb?.();
        session.stopPresentationWatchdog?.();
        session.sendInput?.cancelPending?.();
        getInput().releaseAll();
        getTransfer?.()?.resetSession?.();
        session.pc.close();
        video.srcObject = null;
        resetRemoteCursor();
        showConnection(reason, true);
      };
      channel.onmessage = async ({ data }) => {
        if (session !== current) return;
        if (typeof data === 'string' && data.startsWith('{')) {
          try {
            const msg = JSON.parse(data);
            if (msg?.type === 'host-update-state' && current === session) {
              receiveHostUpdate(msg.update);
              return;
            }
            if (msg?.type === 'direction-switched') {
              directionSwitched();
              return;
            }
            if (msg?.type === 'sas-result' && current === session) {
              if (msg.ok === false) getTransfer?.()?.showToast(t('sas.requiresUnlock'), 5000);
              return;
            }
            if (msg?.type === 'cursor-embedded' && current === session) {
              stage.classList.toggle('cursor-embedded', !!msg.embedded);
              return;
            }
            if (msg?.type === 'cursor-shape' && current === session && typeof msg.cursor === 'string') {
              const valid = ALLOWED_CURSOR_SHAPES.has(msg.cursor);
              const nextCursor = valid ? msg.cursor : 'default';
              stage.style.cursor = valid ? msg.cursor : '';
              setTouchCursorShape(nextCursor);
              return;
            }
            await getTransfer().handleRemoteMessage(msg);
          } catch {
            // Ignore malformed control payload.
          }
          return;
        }
        if (data === 'display-configuration-changed') {
          await onDisplayConfigChanged();
          return;
        }
        if (data === 'direction-switched' || data === 'session-replaced') directionSwitched(data === 'session-replaced' ? t('conn.lost') : t('conn.directionSwitched'));
      };
      const stream = new MediaStream();
      let firstFrameReady = false;
      const isStreamReady = () => video.srcObject === stream && video.videoWidth > 0 && video.readyState >= 2;
      const markFirstFrameReady = () => {
        if (firstFrameReady) return;
        firstFrameReady = true;
        clearFirstFrameWatchdog(session, true);
        const acknowledge = () => session.sendRaw('video-ready');
        if (channel.readyState === 'open') acknowledge();
        else channel.addEventListener('open', acknowledge, { once: true });
      };
      session.onFirstFrame = () => {
        if (video.srcObject === stream && video.videoWidth > 0) markFirstFrameReady();
      };
      const scheduleFirstFrameWatchdog = () => {
        if (firstFrameReady || session.firstFrameTimer || current !== session ||
            document.visibilityState !== 'visible' || hostUpdating || suppressAutoReconnect) return;
        session.firstFrameTimer = setTimeout(async () => {
          session.firstFrameTimer = null;
          if (current !== session || firstFrameReady || document.visibilityState !== 'visible' || hostUpdating || suppressAutoReconnect) return;
          if (isStreamReady()) {
            markFirstFrameReady();
            ensureVideoPlaying();
            return;
          }
          const diagBefore = await readInboundVideoDiag(pc);
          if (current !== session || firstFrameReady || document.visibilityState !== 'visible' || hostUpdating || suppressAutoReconnect) return;
          const keyframeRequested = (!diagBefore || !diagBefore.framesDecoded) &&
            Boolean(session.sendRaw('request-keyframe'));
          if (!keyframeRequested && (!diagBefore || !diagBefore.framesDecoded) && channel.readyState !== 'open') {
            channel.addEventListener('open', () => {
              if (current === session && !firstFrameReady) session.sendRaw('request-keyframe');
            }, { once: true });
          }
          ensureVideoPlaying();
          const retryWaitMs = 2500 + startupRecoveryAttempts * 2000;
          session.firstFrameTimer = setTimeout(async () => {
            session.firstFrameTimer = null;
            if (current !== session || firstFrameReady || document.visibilityState !== 'visible' || hostUpdating || suppressAutoReconnect) return;
            if (isStreamReady()) {
              markFirstFrameReady();
              ensureVideoPlaying();
              return;
            }
            const diagAfter = await readInboundVideoDiag(pc);
            if (current !== session || firstFrameReady || document.visibilityState !== 'visible' || hostUpdating || suppressAutoReconnect) return;
            const hostCodecs = Array.isArray(getHost()?.codecs) ? getHost().codecs : [];
            const hostSupportsH264 = hostCodecs.length === 0 || hostCodecs.includes('H264');
            if (hevcTracker.record({
              diagBefore,
              diagAfter,
              keyframeRequested,
              codecPref: getPrefs()?.codec,
              hostSupportsH264,
              alreadyFellBack: hevcAutoFallback,
              streamReady: isStreamReady(),
            })) {
              hevcAutoFallback = true;
              hevcTracker.reset();
              startupRecoveryAttempts = 0;
              clearAutoReconnect(false);
              const transfer = getTransfer?.();
              if (transfer && !transfer.hasActionToast?.()) {
                transfer.showToast(t('net.switchedH264'), 6000);
              }
              connect();
              return;
            }
            if (!diagAfter || !diagAfter.framesDecoded || !isStreamReady()) {
              if (startupRecoveryAttempts < 2) {
                startupRecoveryAttempts++;
                clearAutoReconnect(false);
                connect();
              } else {
                stopSession();
                showConnection(t('conn.lost'), true, {
                  context: 'WebRTC video stream',
                  error: 'No video frames decoded after recovery retries',
                });
                const prefsNow = getPrefs();
                if (prefsNow) {
                  const actions = resolveSlowConnectActions({
                    ice: 'connected',
                    pkts: diagAfter?.packetsReceived || 0,
                    decoded: diagAfter?.framesDecoded ?? 0,
                    codecMime: diagAfter?.codec || '',
                    codecPref: prefsNow.codec,
                    dataSaver: prefsNow.dataSaver,
                    canH264: hostSupportsH264,
                  });
                  $('dataSaverButton').hidden = !actions.showDataSaver;
                  $('fallbackH264Button').hidden = !actions.showFallbackH264;
                  if (actions.showFallbackH264 || actions.showDataSaver) $('reconnect').hidden = true;
                }
              }
            } else {
              ensureVideoPlaying();
            }
          }, retryWaitMs);
        }, 1500);
      };
      session.armFirstFrameWatchdog = scheduleFirstFrameWatchdog;
      video.onloadeddata = () => {
        if (current !== session || video.srcObject !== stream || !video.videoWidth) return;
        clearTimeout(connectOverlayTimer);
        video.onloadeddata = null;
        markFirstFrameReady();
      };
      const playback = createPlaybackController(video, {
        getAudio: () => Boolean(getPrefs()?.audio),
        onChange: ({ needsGesture }) => {
          if (current === session && !needsGesture) $('connection').classList.remove('blocked');
          refreshSound();
        },
        onBlocked: () => showPlaybackResumePrompt(),
      });
      const ensureVideoPlaying = (force = false) => {
        if (current !== session || video.srcObject !== stream) return;
        playback.ensurePlaying(force);
      };
      const bindStream = () => {
        if (video.srcObject === stream) video.srcObject = null;
        video.srcObject = stream;
        ensureVideoPlaying(true);
      };
      session.ensurePlaying = ensureVideoPlaying;
      session.applyAudio = () => {
        playback.reset();
        ensureVideoPlaying(true);
        refreshSound();
      };
      session.unlockPlayback = () => {
        if (current !== session || video.srcObject !== stream) return;
        playback.unlock();
      };
      const showPlaybackResumePrompt = () => {
        clearFirstFrameWatchdog(session, false);
        showPlaybackResume(() => {
          if (current !== session) return;
          ensureVideoPlaying(true);
          startSlowConnectDiag(session);
          scheduleFirstFrameWatchdog();
        });
      };
      session.resumeVideo = ensureVideoPlaying;
      session.isPlaybackBlocked = () => playback.needsGesture;
      session.isPlayInFlight = () => false;
      session.applyAudio = playback.applyAudio;
      session.tryAutoUnmute = playback.tryAutoUnmute;
      const jb = createJitterBufferController(pc, () => current === session);
      session.stopJb = jb.stop;
      const presentationWatchdog = createPresentationWatchdog({
        video,
        isSessionActive: () => current === session && session.pc?.connectionState === 'connected',
        isSuppressed: () => Boolean(hostUpdating || suppressAutoReconnect),
        readDiag: () => readInboundVideoDiag(pc),
        onResumeVideo: () => session.resumeVideo?.(),
        onRequestKeyframe: () => session.sendRaw('request-keyframe'),
        onReconnect: () => {
          clearAutoReconnect(true);
          connect();
        },
      });
      session.stopPresentationWatchdog = presentationWatchdog.stop;
      session.resetPresentationWatchdog = presentationWatchdog.reset;
      session.onPresentationPause = presentationWatchdog.onPause;
      session.onPresentationPlaying = () => {
        playback.onPlaying();
        presentationWatchdog.onPlaying();
      };
      pc.ontrack = ({ track, receiver }) => {
        if (current !== session) return;
        stream.addTrack(track);
        if (track.kind === 'video') {
          jb.setReceiver(receiver);
          syncHdrComposition(session);
          bindStream();
          track.onunmute = () => {
            if (current === session && video.paused) ensureVideoPlaying();
          };
        } else if (video.srcObject === stream) {
          // WebKit can keep a black frame when a track arrives after srcObject was bound.
          bindStream();
        }
      };
      pc.oniceconnectionstatechange = () => {
        if (current !== session) return;
        lastIceState = pc.iceConnectionState || 'none';
        if (lastIceState === 'failed' || lastIceState === 'disconnected') snapshotRtcStats(pc);
      };
      pc.onconnectionstatechange = () => {
        if (current !== session) return;
        lastConnState = pc.connectionState || 'none';
        lastIceState = pc.iceConnectionState || lastIceState;
        syncHdrComposition(session);
        if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') resetHud();
        if (pc.connectionState === 'connected') {
          clearAutoReconnect(true);
          if (!video.srcObject && stream.getVideoTracks().length > 0) bindStream();
          else ensureVideoPlaying();
          scheduleFirstFrameWatchdog();
          scheduleHide();
          jb.start();
          presentationWatchdog.start();
        } else if (pc.connectionState === 'disconnected') {
          jb.stop();
          presentationWatchdog.stop();
          snapshotRtcStats(pc);
          if (hostUpdating) return;
          clearTimeout(disconnectTimer);
          disconnectTimer = setTimeout(() => {
            if (hostUpdating || current !== session || pc.connectionState !== 'disconnected') return;
            scheduleAutoReconnect(t('conn.lost'));
          }, 1500);
        } else if (pc.connectionState === 'failed') {
          jb.stop();
          presentationWatchdog.stop();
          snapshotRtcStats(pc);
          if (hostUpdating) return;
          if (!scheduleAutoReconnect(t('conn.lost'))) {
            video.pause();
            video.srcObject = null;
            showConnection(t('conn.lost'), true, {
              context: 'WebRTC session',
              error: `PeerConnection failed (ice=${pc.iceConnectionState || 'unknown'})`,
            });
          }
        }
      };
      const transceiver = pc.addTransceiver('video', { direction: 'recvonly' });
      const streamGeometry = {
        pixelWidth: Math.max(2, Math.floor(Math.round(display.pixelWidth) / 2) * 2),
        pixelHeight: Math.max(2, Math.floor(Math.round(display.pixelHeight) / 2) * 2),
      };
      const requestFps = prefs.fps;
      const offerFps = getOfferFps ? getOfferFps() : prefs.fps;
      let autoHEVC = !preferHdr && effectiveCodec === 'auto' &&
        await supportsEfficientHEVC(host.codecs, localCodecs, streamGeometry, requestFps);
      const preferred = codecName(preferHdr ? 'H265' : (effectiveCodec === 'auto' ? (autoHEVC ? 'H265' : 'H264') : effectiveCodec));
      if (localCodecs.length && transceiver.setCodecPreferences) {
        transceiver.setCodecPreferences(sortVideoCodecs(localCodecs, preferred, autoHEVC, preferHdr));
      }
      if (prefs.audio) pc.addTransceiver('audio', { direction: 'recvonly' });
      const offerMeta = await setViewerOffer(pc, streamGeometry, offerFps, effectiveCodec, requestFps, preferHdr);
      // The browser connects to the private UDP candidate in the host answer.
      if (generation !== version) return;
      session.preferHdr = Boolean(offerMeta.hdr);
      if (preferHdr && !session.preferHdr) {
        main10 = false;
        main10Probe = Promise.resolve(false);
        autoHEVC = effectiveCodec === 'auto' &&
          await supportsEfficientHEVC(host.codecs, localCodecs, streamGeometry, requestFps);
        if (generation !== version) return;
      }
      const request = {
        sdp: pc.localDescription.sdp,
        displayID: display.id,
        fps: requestFps,
        audio: prefs.audio,
        showCursor: false,
        clientId: getClientId(),
      };
      if (prefs.dataSaver) request.maxBitrateMbps = 3;
      if (prefs.codec !== 'auto') request.codec = prefs.codec;
      if (offerMeta.hdr && !prefs.dataSaver) {
        request.hdr = true;
        if (prefs.codec === 'auto') request.preferredCodec = 'H265';
      } else if (autoHEVC) request.preferredCodec = 'H265';
      else if (hevcAutoFallback && prefs.codec === 'auto') request.preferredCodec = 'H264';
      if (offerMeta?.hevcLevel) request.hevcLevel = offerMeta.hevcLevel;
      if (switchDirection) request.switchDirection = true;
      const maxSize = resolveOfferMaxSize(touchViewer, streamGeometry, Boolean(prefs.dataSaver));
      if (maxSize) {
        request.maxWidth = maxSize.maxWidth;
        request.maxHeight = maxSize.maxHeight;
      }
      session.offerMaxSize = maxSize ? { maxWidth: maxSize.maxWidth, maxHeight: maxSize.maxHeight } : null;
      session.fps = request.fps;
      const answer = await api('/api/offer', 'POST', request);
      session.id = answer.sessionID;
      if (generation !== version) {
        retire(session);
        return;
      }
      await pc.setRemoteDescription({ type: 'answer', sdp: answer.sdp });
      if (generation !== version) return;
      onSessionReady?.();
      $('sound').disabled = false;
      ensureVideoPlaying();
    } catch (error) {
      if (generation !== version) return;
      retire(current);
      current = null;
      resetRemoteCursor();
      if (error.status === 401 || error.authRequired) {
        suppressAutoReconnect = true;
        clearAutoReconnect(true);
        showAuth();
      } else if (error.code === 'reverse-control') {
        suppressAutoReconnect = true;
        clearAutoReconnect(true);
        showConnection(t('conn.reverseControl', { name: host.name }), true);
        $('reconnect').hidden = $('addVirtualButton').hidden = true;
        $('switchDirection').hidden = $('keepDirection').hidden = false;
      } else if (error.status && error.status >= 400 && error.status < 500) {
        suppressAutoReconnect = true;
        clearAutoReconnect(true);
        showConnection(t('conn.failed'), true, {
          context: 'WebRTC signaling',
          error: error.message || `HTTP ${error.status}`,
        });
      } else if (!scheduleAutoReconnect(error.message)) {
        showConnection(t('conn.failed'), true, {
          context: 'WebRTC signaling',
          error: error.message || String(error),
        });
      }
    }
  };

  let unlockPointer = null;
  const unlockPlayback = (e) => {
    if (e?.pointerType === 'touch') {
      if (e.type === 'pointerdown') {
        unlockPointer = e.isPrimary ? e.pointerId : null;
        return;
      }
      if (e.type === 'pointerup') {
        if (!e.isPrimary || e.pointerId !== unlockPointer) return;
        unlockPointer = null;
      }
    }
    current?.unlockPlayback?.();
  };
  window.addEventListener('pointerdown', (e) => { if (!e.isPrimary) unlockPointer = null; }, { capture: true, passive: true });
  window.addEventListener('pointercancel', () => { unlockPointer = null; }, { capture: true, passive: true });
  for (const target of [stage, $('connection')]) {
    for (const type of ['pointerdown', 'pointerup', 'touchend']) {
      target.addEventListener(type, unlockPlayback, { capture: true, passive: true });
    }
    target.addEventListener('click', unlockPlayback, { capture: true });
  }
  window.addEventListener('keydown', unlockPlayback, { capture: true, passive: true });
  // Watchdog only needs the pause notification; playback recovery stays with
  // the playback controller (fork v2.2.1), not the old pauseResumeAttempts retry.
  video.addEventListener('pause', () => current?.onPresentationPause?.());

  video.onplaying = () => {
    onVideoPlaying?.();
    if (hostUpdating) return;
    current?.onFirstFrame?.();
    current?.onPresentationPlaying?.();
    if (current?.isInputHealthy()) clearAutoReconnect(true);
    if (completedUpdateVersion !== null) {
      getTransfer().showToast(t('update.completedToast', { version: completedUpdateVersion }), 5000);
      clearCompletedUpdateVersion();
    }
    clearTimeout(connectOverlayTimer);
    clearSlowConnect();
    $('connection').classList.remove('blocked');
    $('connection').hidden = true;
    refreshSound();
    if (!panel.open) stage.focus({ preventScroll: true });
    onFirstFrame();
  };

  const recoverConnection = (event) => {
    if (event?.type === 'visibilitychange') current?.resetPresentationWatchdog?.();
    if (document.visibilityState !== 'visible' || hostUpdating || suppressAutoReconnect || !getDisplay()) return;
    const state = current?.pc?.connectionState;
    if (pendingReconnect || !current || state === 'disconnected' || state === 'failed' || state === 'closed') {
      clearAutoReconnect(true);
      connect();
      return;
    }
    if (state === 'connected') {
      current.armFirstFrameWatchdog?.();
    }
    if (state === 'connected' && video.srcObject) {
      const session = current;
      if (event?.type === 'visibilitychange') {
        session.sendRaw('request-keyframe');
        if (touchViewer) {
          const activeStream = video.srcObject;
          video.srcObject = null;
          requestAnimationFrame(() => {
            if (current !== session || document.visibilityState !== 'visible') return;
            if (!video.srcObject) video.srcObject = activeStream;
            session.ensurePlaying?.(true);
          });
        } else if (video.paused) {
          session.ensurePlaying?.(true);
        }
        clearTimeout(foregroundWatchdog);
        readInboundVideoDiag(session.pc).then((before) => {
          if (before?.framesDecoded == null || current !== session) return;
          foregroundWatchdog = setTimeout(async () => {
            if (current !== session || document.visibilityState !== 'visible' || hostUpdating || suppressAutoReconnect) return;
            const after = await readInboundVideoDiag(session.pc);
            if (current !== session || document.visibilityState !== 'visible') return;
            if (after?.framesDecoded != null && after.framesDecoded <= before.framesDecoded) {
              clearAutoReconnect(true);
              connect();
            }
          }, 1200);
        });
      } else if (video.paused) {
        session.ensurePlaying?.(true);
      }
    }
  };
  document.addEventListener('visibilitychange', recoverConnection);
  window.addEventListener('online', recoverConnection);
}
