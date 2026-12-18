import test from 'node:test';
import assert from 'node:assert/strict';

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
};

const { supportsEfficientHEVC } = await import('../web/codec.js');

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
