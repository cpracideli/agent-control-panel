// Pure scroll-direction helper for auto-hiding the mobile bottom dock.
// Rule: "away from the resting edge = hide, returning toward it = show".
// - Chat (.chat-scroll): resting edge is the bottom; scrolling UP hides, scrolling DOWN shows; <= 80px from bottom always shows.
// - Other screens: resting edge is the top; scrolling DOWN hides, scrolling UP shows; < 40px from top always shows.

export const DOCK_HIDE_THRESHOLD = 10;
export const CHAT_BOTTOM_REVEAL_PX = 80;
export const PAGE_TOP_REVEAL_PX = 40;
export const MIN_SCROLLABLE_DELTA = 24;

export function nextDockHideState(prev, { scrollTop, scrollHeight, clientHeight, isChat, hidden }) {
  const maxScroll = Math.max(0, scrollHeight - clientHeight);
  if (maxScroll <= MIN_SCROLLABLE_DELTA) {
    return { lastTop: 0, dir: 0, acc: 0, nextHidden: false };
  }

  const top = Math.max(0, Math.min(scrollTop, maxScroll));

  if (isChat) {
    const distBottom = maxScroll - top;
    if (distBottom <= CHAT_BOTTOM_REVEAL_PX) {
      return { lastTop: top, dir: 0, acc: 0, nextHidden: false };
    }
  } else if (top < PAGE_TOP_REVEAL_PX) {
    return { lastTop: top, dir: 0, acc: 0, nextHidden: false };
  }

  if (!prev) {
    return { lastTop: top, dir: 0, acc: 0, nextHidden: hidden };
  }

  const delta = top - prev.lastTop;
  if (delta === 0) {
    return { ...prev, nextHidden: hidden };
  }

  // moveDir: +1 means "away from resting edge" (wants hide), -1 means "toward resting edge" (wants show).
  const moveDir = isChat ? (delta < 0 ? 1 : -1) : (delta > 0 ? 1 : -1);
  const acc = prev.dir === moveDir ? prev.acc + Math.abs(delta) : Math.abs(delta);

  let nextHidden = hidden;
  if (acc >= DOCK_HIDE_THRESHOLD) {
    nextHidden = moveDir === 1;
  }

  return { lastTop: top, dir: moveDir, acc, nextHidden };
}

const IGNORED_TAGS = new Set(['TEXTAREA', 'INPUT', 'SELECT']);
const IGNORED_ANCESTORS = '.sheet-bg, .sheet, .modal-bg, .modal, .asheet-bg, .asheet, .doc-bg, .gsearch-bg, .wac-modal-bg, .chat-list, .nav, .dock';

export function isDockScrollTarget(el, viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800) {
  if (!el || el.nodeType !== 1) return false;
  if (IGNORED_TAGS.has(el.tagName) || el.isContentEditable) return false;
  if (typeof el.closest === 'function') {
    if (el.closest(IGNORED_ANCESTORS)) return false;
    const layer = el.closest('.tab-layer');
    if (layer && !layer.classList.contains('active')) return false;
    const screen = el.closest('.screen');
    if (screen && !screen.classList.contains('top')) return false;
  }
  const minHeight = Math.min(260, viewportHeight * 0.4);
  if ((el.clientHeight || 0) < minHeight) return false;
  if ((el.scrollHeight || 0) - (el.clientHeight || 0) <= MIN_SCROLLABLE_DELTA) return false;
  return true;
}
