import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlaybackController } from '../web/playback.js';

function makeVideo({ muted = true, paused = true, play = null } = {}) {
  const video = {
    srcObject: { id: 'stream' },
    muted,
    paused,
    calls: [],
    play() {
      this.calls.push(this.muted);
      if (play) return play(this);
      this.paused = false;
      return Promise.resolve();
    },
  };
  return video;
}

test('does not call play before a stream is bound', async () => {
  const video = makeVideo();
  video.srcObject = null;
  const controller = createPlaybackController(video, { getAudio: () => true });
  assert.equal(await controller.ensurePlaying(), false);
  assert.deepEqual(video.calls, []);
  assert.equal(controller.needsGesture, false);
});

test('falls back to muted playback when unmuted autoplay is rejected', async () => {
  const video = makeVideo({
    play(v) {
      if (!v.muted) return Promise.reject(new Error('autoplay'));
      v.paused = false;
      return Promise.resolve();
    },
  });
  const changes = [];
  const blocks = [];
  const controller = createPlaybackController(video, {
    getAudio: () => true,
    onChange: (state) => changes.push(state),
    onBlocked: (state) => blocks.push(state),
  });
  assert.equal(await controller.ensurePlaying(), true);
  assert.deepEqual(video.calls, [false, true]);
  assert.equal(video.muted, true);
  assert.equal(video.paused, false);
  assert.equal(controller.audioBlocked, true);
  assert.equal(controller.needsGesture, false);
  assert.deepEqual(blocks, []);
  assert.deepEqual(changes.at(-1), { audioBlocked: true, needsGesture: false });
});

test('requires a gesture when both muted and unmuted play are rejected', async () => {
  let allow = false;
  const video = makeVideo({
    play(v) {
      if (!allow) return Promise.reject(new Error('blocked'));
      v.paused = false;
      return Promise.resolve();
    },
  });
  const blocks = [];
  const changes = [];
  const controller = createPlaybackController(video, {
    getAudio: () => true,
    onChange: (state) => changes.push(state),
    onBlocked: (state) => blocks.push(state),
  });
  assert.equal(await controller.ensurePlaying(), false);
  assert.deepEqual(video.calls, [false, true]);
  assert.equal(video.paused, true);
  assert.equal(controller.audioBlocked, true);
  assert.equal(controller.needsGesture, true);
  assert.deepEqual(blocks, [{ audioBlocked: true, needsGesture: true }]);

  await controller.ensurePlaying();
  assert.equal(blocks.length, 2, 'blocked prompt must be re-requested if another retry fails');

  allow = true;
  assert.equal(await controller.unlock(), true);
  assert.equal(video.muted, false);
  assert.equal(video.paused, false);
  assert.equal(controller.audioBlocked, false);
  assert.equal(controller.needsGesture, false);
  assert.deepEqual(changes.at(-1), { audioBlocked: false, needsGesture: false });
});

test('does not mute an element that the user already unmuted', async () => {
  let rejectUnmuted = true;
  const video = makeVideo({
    play(v) {
      if (!v.muted && rejectUnmuted) return Promise.reject(new Error('autoplay'));
      v.paused = false;
      return Promise.resolve();
    },
  });
  const controller = createPlaybackController(video, { getAudio: () => true });
  assert.equal(await controller.ensurePlaying(), true);
  assert.equal(video.muted, true);
  assert.equal(controller.audioBlocked, true);

  rejectUnmuted = false;
  video.muted = false;
  assert.equal(await controller.ensurePlaying(), true);
  assert.deepEqual(video.calls.slice(2), [false]);
  assert.equal(video.muted, false);
  assert.equal(controller.audioBlocked, false);
  assert.equal(controller.needsGesture, false);
});

test('reset clears blocked state and forces a fresh unmuted attempt', async () => {
  let rejectAll = true;
  const video = makeVideo({
    play(v) {
      if (rejectAll) return Promise.reject(new Error('blocked'));
      v.paused = false;
      return Promise.resolve();
    },
  });
  const controller = createPlaybackController(video, { getAudio: () => true });
  assert.equal(await controller.ensurePlaying(), false);
  assert.equal(controller.needsGesture, true);

  rejectAll = false;
  controller.reset();
  assert.equal(controller.needsGesture, false);
  assert.equal(controller.audioBlocked, false);
  assert.equal(await controller.ensurePlaying(true), true);
  assert.equal(video.calls.at(-1), false);
  assert.equal(video.muted, false);
  assert.equal(video.paused, false);
});
