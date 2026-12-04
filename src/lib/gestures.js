// Pure gesture physics & conflict-guard helpers shared across touch interactions
// (chat drawer, bottom sheets/modals, edge-back navigation, and swipeable rows).

/**
 * iOS-style rubber-band resistance for overscroll past a boundary.
 * Always returns a non-negative resisted distance for a positive `overshoot`.
 */
export function rubberBand(overshoot, dimension = 320, factor = 0.55) {
  const o = Math.max(0, Number(overshoot) || 0);
  const d = Math.max(1, Number(dimension) || 320);
  if (o === 0) return 0;
  return (o * d * factor) / (d + o * factor);
}

/**
 * Signed velocity (px/ms) sampled over the trailing `windowMs` of the gesture.
 * Returns 0 if the finger paused for >= `pauseMs` before lifting (prevents accidental flings).
 */
export function computeVelocity(samples, endTime, windowMs = 100, pauseMs = 150) {
  if (!Array.isArray(samples) || samples.length < 2) return 0;
  const [lastPos, lastTs] = samples[samples.length - 1];
  if (Number.isFinite(endTime) && endTime - lastTs >= pauseMs) return 0;
  let first = samples[0];
  for (let i = samples.length - 2; i >= 0; i--) {
    if (lastTs - samples[i][1] <= windowMs) first = samples[i];
    else break;
  }
  const dt = lastTs - first[1];
  if (dt <= 0) return 0;
  return (lastPos - first[0]) / dt;
}

/**
 * Unified release decision: triggers when passing the distance ratio OR on a fast flick
 * in the target direction, unless the user explicitly reversed direction at release.
 */
export function shouldSnapDismiss({
  offset,
  size,
  velocity,
  distanceRatio = 0.35,
  velocityThreshold = 0.45,
  minFlickDistance = 24,
  reverseCancelVelocity = -0.2,
}) {
  const pos = Number(offset) || 0;
  const dim = Math.max(1, Number(size) || 1);
  const v = Number(velocity) || 0;
  if (pos <= 0) return false;
  if (v < reverseCancelVelocity) return false;
  return pos > dim * distanceRatio || (v >= velocityThreshold && pos >= minFlickDistance);
}

/**
 * Release transition duration (ms) adapted to release velocity so fast flings settle briskly
 * while gentle drops finish smoothly without feeling sluggish.
 */
export function releaseDurationMs(remainingPx, velocityPxPerMs, minMs = 160, maxMs = 340, defaultMs = 280) {
  const dist = Math.max(0, Math.abs(Number(remainingPx) || 0));
  const v = Math.abs(Number(velocityPxPerMs) || 0);
  if (dist < 1) return minMs;
  if (v <= 0.05) return defaultMs;
  return Math.round(Math.max(minMs, Math.min(maxMs, (dist / v) * 1.15)));
}

/**
 * Reads the live computed translate(x, y) of an element so mid-animation touches can catch
 * and interrupt it seamlessly without jumping.
 */
export function readTranslateXY(el) {
  if (!el || typeof window === 'undefined' || typeof getComputedStyle !== 'function') {
    return { x: 0, y: 0 };
  }
  try {
    const tf = getComputedStyle(el).transform;
    if (!tf || tf === 'none') return { x: 0, y: 0 };
    const m = new DOMMatrixReadOnly(tf);
    return { x: Number.isFinite(m.m41) ? m.m41 : 0, y: Number.isFinite(m.m42) ? m.m42 : 0 };
  } catch {
    return { x: 0, y: 0 };
  }
}

/**
 * Returns true if the user currently has a non-empty text selection, so touch gestures
 * never steal selection handles inside chat messages or code blocks.
 */
export function hasActiveTextSelection(win = typeof window !== 'undefined' ? window : null) {
  try {
    const sel = win?.getSelection?.();
    return Boolean(sel && !sel.isCollapsed && String(sel.toString() || '').trim().length > 0);
  } catch {
    return false;
  }
}

/**
 * Checks whether any scrollable ancestor between `target` and `stopAt` can scroll horizontally
 * in the drag direction (`dx > 0` = finger moving right = scrolling left; `dx < 0` = scrolling right).
 */
export function canScrollHorizontally(target, stopAt, dx = 0) {
  if (!target || typeof target !== 'object') return false;
  let el = target.nodeType === 1 ? target : target.parentElement;
  while (el && el !== stopAt) {
    if (el.classList?.contains('tr-svg') || el.dataset?.noEdgeBack === '1') return true;
    const sw = el.scrollWidth || 0;
    const cw = el.clientWidth || 0;
    if (sw > cw + 2) {
      let overflowX = 'auto';
      try {
        if (typeof getComputedStyle === 'function') overflowX = getComputedStyle(el).overflowX;
      } catch {}
      if (overflowX === 'auto' || overflowX === 'scroll' || overflowX === 'overlay') {
        const sl = el.scrollLeft || 0;
        const maxSl = sw - cw;
        if (dx === 0) return true;
        if (dx > 0 && sl > 1) return true;
        if (dx < 0 && sl < maxSl - 1) return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}
