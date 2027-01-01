const softUnshiftedCodes = {
  ' ': 'Space',
  '-': 'Minus',
  '=': 'Equal',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  '\\': 'Backslash',
  ';': 'Semicolon',
  "'": 'Quote',
  '`': 'Backquote',
  ',': 'Comma',
  '.': 'Period',
  '/': 'Slash',
};

const softShiftedCodes = {
  '!': 'Digit1',
  '@': 'Digit2',
  '#': 'Digit3',
  '$': 'Digit4',
  '%': 'Digit5',
  '^': 'Digit6',
  '&': 'Digit7',
  '*': 'Digit8',
  '(': 'Digit9',
  ')': 'Digit0',
  '_': 'Minus',
  '+': 'Equal',
  '{': 'BracketLeft',
  '}': 'BracketRight',
  '|': 'Backslash',
  ':': 'Semicolon',
  '"': 'Quote',
  '\u201c': 'Quote',
  '\u201d': 'Quote',
  '~': 'Backquote',
  '<': 'Comma',
  '>': 'Period',
  '?': 'Slash',
};

export function resolveSoftShortcut(value, mods) {
  if (typeof value !== 'string' || value.length !== 1 || !mods) return null;
  if (/^[a-z]$/i.test(value)) return { code: 'Key' + value.toUpperCase(), shift: false };
  if (/^\d$/.test(value)) return { code: 'Digit' + value, shift: false };
  const unshifted = softUnshiftedCodes[value];
  if (unshifted) return { code: unshifted, shift: false };
  if (mods & 14) {
    if (value === '\u2018' || value === '\u2019') return { code: 'Quote', shift: false };
    const shifted = softShiftedCodes[value];
    if (shifted) return { code: shifted, shift: true };
  }
  return null;
}

const hangulDegradedKeys = new Set(['', 'HangulMode', 'Process', 'Unidentified', 'Alt', 'AltGraph']);
const hangulDegradedKeyCodes = new Set([21, 18, 229]);
export function isZenkakuHankaku(key) {
  return key === 'Hankaku' || key === 'Zenkaku' || key === 'ZenkakuHankaku';
}
const imeKeyCodes = new Map([
  ['HangulMode', 'Lang1'],
  ['HanjaMode', 'Lang2'],
  ['KanaMode', 'KanaMode'],
  ['Hiragana', 'KanaMode'],
  ['Katakana', 'KanaMode'],
  ['HiraganaKatakana', 'KanaMode'],
  ['Convert', 'Convert'],
  ['NonConvert', 'NonConvert'],
  ['Eisu', 'Lang2'],
  ['Alphanumeric', 'Lang2'],
]);

export function createKeyCodeResolver(held) {
  const resolvedCodes = new Map();
  const unresolvedShifts = new Map();

  function rawKeyCode(event) {
    return event.code && event.code !== 'Unidentified' ? event.code : '';
  }

  function isUnresolvedShift(raw, event) {
    return !raw && event.key === 'Shift';
  }

  function resolveStaticCode(raw, event) {
    if (event.key === 'HangulMode') return 'Lang1';
    if ((!raw || raw === 'Lang5' || raw === 'ZenkakuHankaku') && isZenkakuHankaku(event.key)) return 'Backquote';
    return raw || imeKeyCodes.get(event.key) || '';
  }

  function matchesResolvedEntry(raw, event, entry) {
    if (!entry) return false;
    if (raw) return true;
    if (entry.code === 'Backquote' && isZenkakuHankaku(event.key)) return true;
    if (!hangulDegradedKeys.has(event.key || '')) return false;
    const kc = event.keyCode || 0;
    if (kc && kc !== entry.keyCode && !hangulDegradedKeyCodes.has(kc)) return false;
    if (event.location && entry.location && event.location !== entry.location) return false;
    return true;
  }

  function findShiftByLocation(loc) {
    let found = '';
    for (const [code, entryLoc] of unresolvedShifts) {
      if (entryLoc === loc) found = code;
    }
    return found;
  }

  function lastUnresolvedShift() {
    let found = '';
    for (const code of unresolvedShifts.keys()) found = code;
    return found;
  }

  function resolveUnresolvedShiftDown(event) {
    const loc = event.location || 0;
    if (event.repeat) {
      if (loc === 2 && (unresolvedShifts.has('ShiftRight') || held.has('ShiftRight'))) return 'ShiftRight';
      if (loc === 1 && (unresolvedShifts.has('ShiftLeft') || held.has('ShiftLeft'))) return 'ShiftLeft';
      if (unresolvedShifts.size === 1) return lastUnresolvedShift();
      const byLoc = findShiftByLocation(loc);
      if (byLoc) return byLoc;
      const hasL = held.has('ShiftLeft');
      const hasR = held.has('ShiftRight');
      if (hasL !== hasR) return hasR ? 'ShiftRight' : 'ShiftLeft';
    }
    if (loc === 2 || loc === 1) {
      const code = loc === 2 ? 'ShiftRight' : 'ShiftLeft';
      const migrated = migrateInferredShift(code, loc);
      if (migrated) return migrated;
      unresolvedShifts.set(code, loc);
      return code;
    }
    const code = held.has('ShiftLeft') && !held.has('ShiftRight') ? 'ShiftRight' : 'ShiftLeft';
    unresolvedShifts.set(code, loc);
    return code;
  }

  function migrateInferredShift(code, newLoc) {
    if ((code === 'ShiftLeft' || code === 'ShiftRight') && unresolvedShifts.get(code) === 0) {
      const other = code === 'ShiftLeft' ? 'ShiftRight' : 'ShiftLeft';
      if (!held.has(other)) {
        unresolvedShifts.delete(code);
        if (newLoc) unresolvedShifts.set(code, newLoc);
        unresolvedShifts.set(other, 0);
        return other;
      }
    }
    return '';
  }

  function matchHeldShiftFallback(code) {
    if ((code === 'ShiftLeft' || code === 'ShiftRight') && !held.has(code) && !unresolvedShifts.has(code)) {
      const other = code === 'ShiftLeft' ? 'ShiftRight' : 'ShiftLeft';
      if (unresolvedShifts.get(other) === 0 || held.has(other)) return other;
    }
    return '';
  }

  function resolveUnresolvedShiftUp(event) {
    const loc = event.location || 0;
    if (loc === 2) {
      if (unresolvedShifts.delete('ShiftRight') || held.has('ShiftRight')) return 'ShiftRight';
      if (unresolvedShifts.get('ShiftLeft') === 0 || held.has('ShiftLeft')) {
        unresolvedShifts.delete('ShiftLeft');
        return 'ShiftLeft';
      }
      return 'ShiftRight';
    }
    if (loc === 1) {
      if (unresolvedShifts.delete('ShiftLeft') || held.has('ShiftLeft')) return 'ShiftLeft';
      if (unresolvedShifts.get('ShiftRight') === 0 || held.has('ShiftRight')) {
        unresolvedShifts.delete('ShiftRight');
        return 'ShiftRight';
      }
      return 'ShiftLeft';
    }
    const code = findShiftByLocation(loc) || lastUnresolvedShift() ||
      (held.has('ShiftRight') && !held.has('ShiftLeft') ? 'ShiftRight' : 'ShiftLeft');
    unresolvedShifts.delete(code);
    const other = code === 'ShiftLeft' ? 'ShiftRight' : 'ShiftLeft';
    if (held.has(other)) unresolvedShifts.set(other, 0);
    return code;
  }

  function hasResolvedKey(event) {
    const raw = rawKeyCode(event);
    if (isUnresolvedShift(raw, event)) return true;
    if (resolveStaticCode(raw, event)) return true;
    if (event.type !== 'keyup' && !event.repeat) return false;
    return matchesResolvedEntry(raw, event, resolvedCodes.get(raw));
  }

  function resolveEvent(event, onStaleRelease) {
    const down = event.type === 'keydown';
    const raw = rawKeyCode(event);
    if (isUnresolvedShift(raw, event)) {
      return down ? resolveUnresolvedShiftDown(event) : resolveUnresolvedShiftUp(event);
    }
    if (down) {
      const entry = resolvedCodes.get(raw);
      const prev = matchesResolvedEntry(raw, event, entry) ? entry.code : undefined;
      const code = event.repeat && prev ? prev : resolveStaticCode(raw, event);
      if (!code) return '';
      if (event.repeat) {
        const fallback = matchHeldShiftFallback(code);
        if (fallback) return fallback;
      } else {
        const migrated = migrateInferredShift(code, 0);
        if (migrated) return migrated;
      }
      if (prev && prev !== code) {
        resolvedCodes.delete(raw);
        onStaleRelease?.(prev);
      }
      if (code !== raw && !(event.repeat && prev)) {
        resolvedCodes.set(raw, { code, keyCode: event.keyCode || 0, location: event.location || 0 });
      }
      return code;
    }
    const entry = resolvedCodes.get(raw);
    let code;
    if (matchesResolvedEntry(raw, event, entry)) {
      code = entry.code;
      resolvedCodes.delete(raw);
    } else {
      code = resolveStaticCode(raw, event);
    }
    if (code) {
      if (resolvedCodes.size) {
        for (const [source, resolved] of resolvedCodes) {
          if (resolved.code === code) resolvedCodes.delete(source);
        }
      }
      const fallback = matchHeldShiftFallback(code);
      if (fallback) {
        unresolvedShifts.delete(fallback);
        return fallback;
      }
      unresolvedShifts.delete(code);
    }
    return code;
  }

  function clear() {
    resolvedCodes.clear();
    unresolvedShifts.clear();
  }

  return { hasResolvedKey, resolveEvent, clear };
}
