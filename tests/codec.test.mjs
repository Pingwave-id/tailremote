import test from 'node:test';
import assert from 'node:assert/strict';

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
};

const { supportsEfficientHEVC, setViewerOffer } = await import('../web/codec.js');

const HOST_CODECS = ['H265', 'H264'];
const RECEIVER_CODECS = [{ mimeType: 'video/H265', sdpFmtpLine: 'profile-id=1;tier-flag=0;tx-mode=srst' }];
const DISPLAY = { pixelWidth: 1920, pixelHeight: 1080 };
const HOST_HEVC_SUPPORTED = async () => {
  probeCalls++;
  return { supported: true, smooth: true, powerEfficient: true };
};

let probeCalls = 0;

function setBrowser(userAgent, decodingInfo = HOST_HEVC_SUPPORTED) {
  probeCalls = 0;
  storage.clear();
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { userAgent, mediaCapabilities: { decodingInfo } },
  });
}

test('does not auto-select HEVC on Chrome iOS despite optimistic WebKit probe', async () => {
  setBrowser(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/137.0.7151.107 Mobile/15E148 Safari/604.1',
  );
  assert.equal(await supportsEfficientHEVC(HOST_CODECS, RECEIVER_CODECS, DISPLAY, 60), false);
  assert.equal(probeCalls, 0);
});

test('still auto-selects HEVC on Safari iOS', async () => {
  setBrowser(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  );
  assert.equal(await supportsEfficientHEVC(HOST_CODECS, RECEIVER_CODECS, DISPLAY, 60), true);
  assert.ok(probeCalls > 0);
});

test('still auto-selects HEVC on desktop Chrome with hardware decode', async () => {
  setBrowser(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
  );
  assert.equal(await supportsEfficientHEVC(HOST_CODECS, RECEIVER_CODECS, DISPLAY, 60), true);
});

test('does not cache failed decoder probes', async () => {
  setBrowser('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, Gecko) Chrome/159.0.0.0 Safari/537.36', async () => {
    probeCalls++;
    return { supported: true, smooth: false, powerEfficient: true };
  });
  assert.equal(await supportsEfficientHEVC(HOST_CODECS, RECEIVER_CODECS, DISPLAY, 60), false);
  const firstCalls = probeCalls;
  assert.ok(firstCalls > 0);
  assert.equal(await supportsEfficientHEVC(HOST_CODECS, RECEIVER_CODECS, DISPLAY, 60), false);
  assert.ok(probeCalls > firstCalls, 'failed probe must be retried, not served from cache');
});

test('setViewerOffer upgrades Main profile levels and skips packetization-mode=0', async () => {
  setBrowser('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/159.0.0.0', async () => ({
    supported: true, smooth: true, powerEfficient: true,
  }));
  const offerSdp = [
    'v=0', 'm=video 9 UDP/TLS/RTP/SAVPF 102 103 104',
    'a=rtpmap:102 H264/90000',
    'a=fmtp:102 packetization-mode=1;profile-level-id=4d001f',
    'a=rtpmap:103 H264/90000',
    'a=fmtp:103 packetization-mode=0;profile-level-id=4d001f',
    'a=rtpmap:104 H264/90000',
    'a=fmtp:104 packetization-mode=1;profile-level-id=42e01f',
    '',
  ].join('\r\n');
  const calls = [];
  const pc = {
    async createOffer() { return { type: 'offer', sdp: offerSdp }; },
    async setLocalDescription(desc) { calls.push(desc.sdp); },
  };
  await setViewerOffer(pc, { pixelWidth: 2560, pixelHeight: 1440 }, 60, 'h264');
  assert.equal(calls.length, 1);
  assert.match(calls[0], /a=fmtp:102 packetization-mode=1;profile-level-id=4d0033\r\n/);
  assert.match(calls[0], /a=fmtp:103 packetization-mode=0;profile-level-id=4d001f\r\n/);
  assert.match(calls[0], /a=fmtp:104 packetization-mode=1;profile-level-id=42e033\r\n/);
});
