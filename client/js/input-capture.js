export function computeNormalizedCoords(videoEl, clientX, clientY) {
  const rect = videoEl.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;

  const videoWidth = videoEl.videoWidth || videoEl.width || rect.width;
  const videoHeight = videoEl.videoHeight || videoEl.height || rect.height;
  const videoRatio = videoWidth / videoHeight;
  const boxRatio = rect.width / rect.height;

  let renderWidth = rect.width;
  let renderHeight = rect.height;
  let offsetX = 0;
  let offsetY = 0;

  if (boxRatio > videoRatio) {
    renderWidth = rect.height * videoRatio;
    offsetX = (rect.width - renderWidth) / 2;
  } else {
    renderHeight = rect.width / videoRatio;
    offsetY = (rect.height - renderHeight) / 2;
  }

  const x = (clientX - rect.left - offsetX) / renderWidth;
  const y = (clientY - rect.top - offsetY) / renderHeight;

  if (x < 0 || x > 1 || y < 0 || y > 1) return null;
  return { x: Number(x.toFixed(5)), y: Number(y.toFixed(5)) };
}

function charToDomCode(ch) {
  if (!ch || ch.length !== 1) return null;
  if (ch >= 'a' && ch <= 'z') return { code: `Key${ch.toUpperCase()}`, shift: false };
  if (ch >= 'A' && ch <= 'Z') return { code: `Key${ch}`, shift: true };
  if (ch >= '0' && ch <= '9') return { code: `Digit${ch}`, shift: false };
  if (ch === ' ') return { code: 'Space', shift: false };
  const map = {
    '.': 'Period',
    ',': 'Comma',
    '/': 'Slash',
    '-': 'Minus',
    '=': 'Equal',
    ';': 'Semicolon',
    "'": 'Quote',
    '[': 'BracketLeft',
    ']': 'BracketRight',
    '\\': 'Backslash',
    '`': 'Backquote',
  };
  return map[ch] ? { code: map[ch], shift: false } : null;
}

export function attachInputCapture(videoEl, sendInput, options = {}) {
  const { mobileKeyInput = null, onRightClickConsumed = null } = options;
  const heldButtons = new Set();
  let lastMoveSent = 0;
  let nextTapButton = 0;
  let lastCoords = { x: 0.5, y: 0.5 };

  // Touch state
  let touchStartPos = null;
  let touchMoved = false;
  let lastTwoFingerY = null;

  const onMouseMove = e => {
    const now = performance.now();
    if (now - lastMoveSent < 16) return;
    lastMoveSent = now;
    const coords = computeNormalizedCoords(videoEl, e.clientX, e.clientY);
    if (coords) {
      lastCoords = coords;
      sendInput({ kind: 'mouseMove', ...coords });
    }
  };

  const onMouseDown = e => {
    e.preventDefault();
    videoEl.focus();
    const coords = computeNormalizedCoords(videoEl, e.clientX, e.clientY);
    if (coords) {
      lastCoords = coords;
      heldButtons.add(e.button);
      sendInput({ kind: 'mouseDown', button: e.button, ...coords });
    }
  };

  // A drag can finish over the toolbar or the letterbox outside the image.
  const onMouseUp = e => {
    if (!heldButtons.delete(e.button)) return;
    e.preventDefault();
    lastCoords = computeNormalizedCoords(videoEl, e.clientX, e.clientY) || lastCoords;
    sendInput({ kind: 'mouseUp', button: e.button, ...lastCoords });
  };

  const onWheel = e => {
    e.preventDefault();
    sendInput({ kind: 'wheel', deltaX: Math.round(e.deltaX), deltaY: Math.round(e.deltaY) });
  };

  const onContextMenu = e => e.preventDefault();

  const onTouchStart = e => {
    if (e.touches.length === 1) {
      const t = e.touches[0];
      touchStartPos = { x: t.clientX, y: t.clientY };
      touchMoved = false;
      const coords = computeNormalizedCoords(videoEl, t.clientX, t.clientY);
      if (coords) {
        lastCoords = coords;
        sendInput({ kind: 'mouseMove', ...coords });
      }
    } else if (e.touches.length === 2) {
      lastTwoFingerY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      touchMoved = true;
    }
  };

  const onTouchMove = e => {
    e.preventDefault();
    const now = performance.now();
    if (now - lastMoveSent < 16) return;
    lastMoveSent = now;

    if (e.touches.length === 1 && touchStartPos) {
      const t = e.touches[0];
      if (Math.hypot(t.clientX - touchStartPos.x, t.clientY - touchStartPos.y) > 8) {
        touchMoved = true;
      }
      const coords = computeNormalizedCoords(videoEl, t.clientX, t.clientY);
      if (coords) {
        lastCoords = coords;
        sendInput({ kind: 'mouseMove', ...coords });
      }
    } else if (e.touches.length === 2 && lastTwoFingerY !== null) {
      const avgY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      const dy = Math.round((lastTwoFingerY - avgY) * 2);
      lastTwoFingerY = avgY;
      if (dy !== 0) sendInput({ kind: 'wheel', deltaX: 0, deltaY: dy });
    }
  };

  const onTouchEnd = e => {
    if (e.touches.length === 0 && !touchMoved && touchStartPos) {
      const t = e.changedTouches[0];
      const coords = computeNormalizedCoords(videoEl, t.clientX, t.clientY) || lastCoords;
      const btn = nextTapButton;
      nextTapButton = 0;
      onRightClickConsumed?.();
      sendInput({ kind: 'mouseDown', button: btn, ...coords });
      sendInput({ kind: 'mouseUp', button: btn, ...coords });
    }
    if (e.touches.length < 2) lastTwoFingerY = null;
    if (e.touches.length === 0) touchStartPos = null;
  };

  const onKeyDown = e => {
    e.preventDefault();
    sendInput({
      kind: 'keyDown',
      code: e.code,
      key: e.key,
      ctrl: e.ctrlKey,
      shift: e.shiftKey,
      alt: e.altKey,
      meta: e.metaKey,
    });
  };

  const onKeyUp = e => {
    e.preventDefault();
    sendInput({
      kind: 'keyUp',
      code: e.code,
      key: e.key,
    });
  };

  const onMobileInput = () => {
    if (!mobileKeyInput) return;
    const val = mobileKeyInput.value;
    mobileKeyInput.value = '';
    for (const ch of val) {
      const mapped = charToDomCode(ch);
      if (!mapped) continue;
      if (mapped.shift) sendInput({ kind: 'keyDown', code: 'ShiftLeft', key: 'Shift' });
      sendInput({ kind: 'keyDown', code: mapped.code, key: ch });
      sendInput({ kind: 'keyUp', code: mapped.code, key: ch });
      if (mapped.shift) sendInput({ kind: 'keyUp', code: 'ShiftLeft', key: 'Shift' });
    }
  };

  const onMobileKeyDown = e => {
    if (['Enter', 'Backspace', 'Escape', 'Tab'].includes(e.key)) {
      e.preventDefault();
      sendInput({ kind: 'keyDown', code: e.code || e.key, key: e.key });
      sendInput({ kind: 'keyUp', code: e.code || e.key, key: e.key });
    }
  };

  const onBlur = () => {
    heldButtons.clear();
    sendInput({ kind: 'releaseAll' });
  };

  videoEl.tabIndex = 0;
  videoEl.addEventListener('mousemove', onMouseMove);
  videoEl.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp, true);
  videoEl.addEventListener('wheel', onWheel, { passive: false });
  videoEl.addEventListener('contextmenu', onContextMenu);
  videoEl.addEventListener('touchstart', onTouchStart, { passive: true });
  videoEl.addEventListener('touchmove', onTouchMove, { passive: false });
  videoEl.addEventListener('touchend', onTouchEnd);
  videoEl.addEventListener('keydown', onKeyDown);
  videoEl.addEventListener('keyup', onKeyUp);
  mobileKeyInput?.addEventListener('input', onMobileInput);
  mobileKeyInput?.addEventListener('keydown', onMobileKeyDown);
  window.addEventListener('blur', onBlur);

  return {
    setNextTapRightClick(enabled) {
      nextTapButton = enabled ? 2 : 0;
    },
    sendQuickKey(code, key = code) {
      sendInput({ kind: 'keyDown', code, key });
      sendInput({ kind: 'keyUp', code, key });
    },
    sendKeyCombo(codes) {
      for (const code of codes) sendInput({ kind: 'keyDown', code, key: code });
      for (const code of [...codes].reverse()) sendInput({ kind: 'keyUp', code, key: code });
    },
    dispose() {
      videoEl.removeEventListener('mousemove', onMouseMove);
      videoEl.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp, true);
      videoEl.removeEventListener('wheel', onWheel);
      videoEl.removeEventListener('contextmenu', onContextMenu);
      videoEl.removeEventListener('touchstart', onTouchStart);
      videoEl.removeEventListener('touchmove', onTouchMove);
      videoEl.removeEventListener('touchend', onTouchEnd);
      videoEl.removeEventListener('keydown', onKeyDown);
      videoEl.removeEventListener('keyup', onKeyUp);
      mobileKeyInput?.removeEventListener('input', onMobileInput);
      mobileKeyInput?.removeEventListener('keydown', onMobileKeyDown);
      window.removeEventListener('blur', onBlur);
      sendInput({ kind: 'releaseAll' });
    },
  };
}
