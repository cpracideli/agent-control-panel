import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canScrollHorizontally,
  computeVelocity,
  hasActiveTextSelection,
  releaseDurationMs,
  rubberBand,
  shouldSnapDismiss,
} from './gestures.js';

test('rubberBand provides smooth resistance with diminishing returns', () => {
  assert.equal(rubberBand(0, 320), 0);
  assert.equal(rubberBand(-10, 320), 0);
  const a = rubberBand(40, 320);
  const b = rubberBand(160, 320);
  assert.ok(a > 0 && a < 40);
  assert.ok(b > a && b < 160);
  // marginal gain shrinks as overshoot grows
  assert.ok((b - a) / 120 < a / 40);
});

test('computeVelocity averages recent samples and zeroes out after a pause', () => {
  const fast = [[0, 100], [40, 140], [90, 190]];
  assert.ok(computeVelocity(fast, 200) > 0.9);
  // paused 200ms before release -> no fling
  assert.equal(computeVelocity(fast, 400), 0);
  // backward flick is negative
  const back = [[100, 100], [40, 160]];
  assert.ok(computeVelocity(back, 170) < -0.9);
});

test('shouldSnapDismiss triggers on distance or fast flick and respects reverse cancel', () => {
  // past distance threshold even with zero velocity
  assert.equal(shouldSnapDismiss({ offset: 140, size: 320, velocity: 0, distanceRatio: 0.35 }), true);
  // short distance but fast flick
  assert.equal(shouldSnapDismiss({ offset: 40, size: 320, velocity: 0.8, distanceRatio: 0.35 }), true);
  // too short for flick
  assert.equal(shouldSnapDismiss({ offset: 10, size: 320, velocity: 0.8, minFlickDistance: 24 }), false);
  // user reversed direction at release -> cancel dismiss
  assert.equal(shouldSnapDismiss({ offset: 180, size: 320, velocity: -0.4 }), false);
});

test('releaseDurationMs clamps within bounds based on release velocity', () => {
  assert.equal(releaseDurationMs(200, 0), 280);
  assert.equal(releaseDurationMs(200, 3), 160); // very fast flick clamps to minMs
  assert.equal(releaseDurationMs(300, 0.2), 340); // slow drag clamps to maxMs
});

test('hasActiveTextSelection detects non-collapsed text selection', () => {
  assert.equal(hasActiveTextSelection({ getSelection: () => ({ isCollapsed: true, toString: () => '' }) }), false);
  assert.equal(hasActiveTextSelection({ getSelection: () => ({ isCollapsed: false, toString: () => 'hello' }) }), true);
});

test('canScrollHorizontally respects direction and scrollLeft bounds', () => {
  const root = { nodeType: 1, scrollWidth: 390, clientWidth: 390, scrollLeft: 0, parentElement: null };
  const scroller = { nodeType: 1, scrollWidth: 800, clientWidth: 300, scrollLeft: 50, parentElement: root };
  const child = { nodeType: 1, scrollWidth: 100, clientWidth: 100, scrollLeft: 0, parentElement: scroller };
  // moving finger right (dx > 0) scrolls content left -> allowed when scrollLeft > 1
  assert.equal(canScrollHorizontally(child, root, 20), true);
  // at left edge (scrollLeft = 0), moving finger right cannot scroll left further -> edge gesture can take over
  scroller.scrollLeft = 0;
  assert.equal(canScrollHorizontally(child, root, 20), false);
  // moving finger left (dx < 0) can still scroll right
  assert.equal(canScrollHorizontally(child, root, -20), true);
});
