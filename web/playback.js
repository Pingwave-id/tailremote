/**
 * Keeps the remote desktop video playing across browser autoplay policies.
 *
 * WebKit (Safari and Chrome on iOS) can reject play() on a MediaStream even
 * when the element is muted. If that happens, the caller should surface a
 * tap-to-start prompt and call unlock() from a real user gesture.
 */
export function createPlaybackController(video, { getAudio, onChange, onBlocked } = {}) {
  let generation = 0;
  let audioBlocked = false;
  let needsGesture = false;

  const state = () => ({ audioBlocked, needsGesture });
  const notify = () => onChange?.(state());
  const setMuted = (muted) => {
    if (video.muted === muted) return;
    video.muted = muted;
    notify();
  };

  async function attempt(muted) {
    setMuted(muted);
    try {
      await video.play();
      return true;
    } catch {
      return false;
    }
  }

  async function start({ gesture = false } = {}) {
    if (!video.srcObject) return false;
    const run = ++generation;
    const wantAudio = Boolean(getAudio?.());

    // A gesture may unlock sound. Otherwise keep an already-muted stream
    // muted so retries do not fight the browser's autoplay policy; never mute
    // an element the user already unmuted.
    if (wantAudio && (gesture || !audioBlocked || video.paused || !video.muted)) {
      if (await attempt(false)) {
        if (run !== generation) return false;
        audioBlocked = false;
        needsGesture = false;
        notify();
        return true;
      }
      if (run !== generation) return false;
    }

    if (await attempt(true)) {
      if (run !== generation) return false;
      audioBlocked = wantAudio;
      needsGesture = false;
      notify();
      return true;
    }

    if (run === generation) {
      audioBlocked = wantAudio;
      needsGesture = true;
      notify();
      onBlocked?.(state());
    }
    return false;
  }

  return {
    onPlaying() {
      generation += 1;
      audioBlocked = false;
      needsGesture = false;
      notify();
    },
    ensurePlaying(force = false) {
      if (!force && !video.paused && !needsGesture && (!getAudio?.() || !audioBlocked)) {
        return Promise.resolve(true);
      }
      return start();
    },
    unlock() {
      if (!video.srcObject) return Promise.resolve(false);
      if (!video.paused && !audioBlocked && !needsGesture) return Promise.resolve(false);
      return start({ gesture: true });
    },
    reset() {
      ++generation;
      audioBlocked = false;
      needsGesture = false;
      notify();
    },
    get audioBlocked() {
      return audioBlocked;
    },
    get needsGesture() {
      return needsGesture;
    },
  };
}
