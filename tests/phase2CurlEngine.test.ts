import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CurlGeometry, DEFAULT_STRIP_COUNT } from '../src/reader/engine/CurlGeometry';
import { AnimationController } from '../src/reader/engine/AnimationController';
import { PageCurlEngine } from '../src/reader/engine/PageCurlEngine';
import { PageGestureController } from '../src/reader/engine/PageGestureController';

/* ---------------- CurlGeometry Tests ---------------- */

test('CurlGeometry - progress boundaries and clamping', () => {
  const f0 = CurlGeometry.computeFrame('next', 0);
  assert.equal(f0.t, 0);
  assert.equal(f0.ttDeg, 0);
  assert.equal(f0.tdDeg, 0);
  assert.equal(f0.shade, 0);
  assert.equal(f0.strips.length, DEFAULT_STRIP_COUNT);

  const f1 = CurlGeometry.computeFrame('next', 1);
  assert.equal(f1.t, 1);
  assert.ok(Math.abs(f1.ttDeg - 180) < 0.001);
  assert.ok(Math.abs(f1.tdDeg) < 0.001);
  assert.ok(Math.abs(f1.shade) < 0.001);

  // Out-of-bounds clamping
  assert.equal(CurlGeometry.computeFrame('next', -0.5).t, 0);
  assert.equal(CurlGeometry.computeFrame('next', 1.8).t, 1);
  assert.equal(CurlGeometry.computeFrame('next', Number.NaN).t, 0);
});

test('CurlGeometry - forward/backward symmetry and lighting bounds', () => {
  const fwd = CurlGeometry.computeFrame('next', 0.5);
  const bwd = CurlGeometry.computeFrame('prev', 0.5);

  assert.equal(fwd.ttDeg, bwd.ttDeg);
  assert.equal(fwd.tdDeg, bwd.tdDeg);
  assert.equal(fwd.shade, bwd.shade);
  assert.ok(fwd.shade > 0.99);

  for (const s of fwd.strips) {
    assert.ok(s.lit >= 0 && s.lit <= 1, `lit out of bounds: ${s.lit}`);
    assert.ok(s.a1 >= 0 && s.a1 <= 0.621, `a1 out of bounds: ${s.a1}`);
    assert.ok(s.a2 >= 0 && s.a2 <= 0.621, `a2 out of bounds: ${s.a2}`);
  }
});

/* ---------------- AnimationController Tests ---------------- */

test('AnimationController - spring convergence and delta-time clamping', () => {
  let fakeNow = 1000;
  let scheduledCb: ((ts: number) => void) | null = null;
  const controller = new AnimationController({
    now: () => fakeNow,
    requestFrame: (cb) => {
      scheduledCb = cb;
      return 1;
    },
    cancelFrame: () => {
      scheduledCb = null;
    },
  });

  const updates: number[] = [];
  let completed = false;

  controller.animateTo(
    0,
    1,
    (v) => updates.push(v),
    () => {
      completed = true;
    },
    { stiffness: 170, damping: 26 }
  );

  assert.equal(controller.getLifecycle(), 'settling');

  // Even with a huge 5-second tab-switch gap, dt is clamped to 0.032s so spring stays stable
  fakeNow += 5000;
  controller.step(fakeNow);
  assert.ok(updates[0] < 0.25, `dt clamping failed, first jump was ${updates[0]}`);

  // Step simulation until settled
  for (let i = 0; i < 120 && !completed; i++) {
    fakeNow += 16;
    controller.step(fakeNow);
  }

  assert.equal(completed, true);
  assert.equal(controller.getLifecycle(), 'idle');
  assert.equal(updates[updates.length - 1], 1);
  controller.destroy();
});

test('AnimationController - interruption and cancellation', () => {
  let fakeNow = 100;
  let cancelledCount = 0;
  const controller = new AnimationController({
    now: () => fakeNow,
    requestFrame: () => 42,
    cancelFrame: () => {
      cancelledCount++;
    },
  });

  let done1 = false;
  controller.animateTo(0, 1, () => {}, () => { done1 = true; });
  assert.equal(controller.getLifecycle(), 'settling');

  // Interrupt mid-flight with beginDrag
  controller.beginDrag();
  assert.equal(controller.getLifecycle(), 'dragging');
  assert.equal(done1, false);
  assert.ok(cancelledCount >= 1);

  // Cancel resets to idle
  controller.cancel();
  assert.equal(controller.getLifecycle(), 'idle');
});

/* ---------------- PageCurlEngine Sheet Mapping Tests ---------------- */

test('PageCurlEngine - forward and backward sheet texture mapping', () => {
  const totalPages = 7;

  // Opening spread [Blank, 1] -> [2, 3]
  const m0 = PageCurlEngine.resolveSheetMapping('next', 0, totalPages)!;
  assert.equal(m0.underLeftPage, null);
  assert.equal(m0.turningFrontPage, 1);
  assert.equal(m0.turningBackPage, 2);
  assert.equal(m0.underRightPage, 3);

  // Spread [2, 3] -> [4, 5]
  const m1 = PageCurlEngine.resolveSheetMapping('next', 1, totalPages)!;
  assert.equal(m1.underLeftPage, 2);
  assert.equal(m1.turningFrontPage, 3);
  assert.equal(m1.turningBackPage, 4);
  assert.equal(m1.underRightPage, 5);

  // Spread [4, 5] -> [6, 7]
  const m2 = PageCurlEngine.resolveSheetMapping('next', 2, totalPages)!;
  assert.equal(m2.underLeftPage, 4);
  assert.equal(m2.turningFrontPage, 5);
  assert.equal(m2.turningBackPage, 6);
  assert.equal(m2.underRightPage, 7);

  // Backward [4, 5] -> [2, 3]
  const b2 = PageCurlEngine.resolveSheetMapping('prev', 2, totalPages)!;
  assert.equal(b2.underLeftPage, 2);
  assert.equal(b2.turningFrontPage, 4);
  assert.equal(b2.turningBackPage, 3);
  assert.equal(b2.underRightPage, 5);

  // Backward [2, 3] -> [Blank, 1]
  const b1 = PageCurlEngine.resolveSheetMapping('prev', 1, totalPages)!;
  assert.equal(b1.underLeftPage, null);
  assert.equal(b1.turningFrontPage, 2);
  assert.equal(b1.turningBackPage, 1);
  assert.equal(b1.underRightPage, 3);
});

test('PageCurlEngine - single-page PDF, boundaries, and incomplete final spread', () => {
  // Single-page PDF cannot turn
  assert.equal(PageCurlEngine.resolveSheetMapping('next', 0, 1), null);
  assert.equal(PageCurlEngine.resolveSheetMapping('prev', 0, 1), null);

  // Boundaries on 4-page PDF: [null, 1], [2, 3], [4, null]
  assert.equal(PageCurlEngine.resolveSheetMapping('prev', 0, 4), null);
  assert.equal(PageCurlEngine.resolveSheetMapping('next', 2, 4), null);

  // [2, 3] -> [4, null]: underRightPage is null (blank trailing paper)
  const lastTurn = PageCurlEngine.resolveSheetMapping('next', 1, 4)!;
  assert.equal(lastTurn.underLeftPage, 2);
  assert.equal(lastTurn.turningFrontPage, 3);
  assert.equal(lastTurn.turningBackPage, 4);
  assert.equal(lastTurn.underRightPage, null);
});

/* ---------------- PageGestureController Interaction Tests ---------------- */

test('PageGestureController - fast drag commits, slow incomplete drag cancels, tap commits', () => {
  const gc = new PageGestureController();

  // 1. Slow incomplete drag (< 0.42 progress, low velocity) -> cancel
  gc.startDrag(1, 'next', 800, 1000, 0);
  gc.updateDrag(650, 500); // dx = -150 -> t = 150 / 620 ≈ 0.242, vel ≈ 0.48
  const slowEnd = gc.endDrag()!;
  assert.equal(slowEnd.action, 'cancel');
  assert.equal(slowEnd.isTap, false);

  // 2. Fast flick drag (low progress but velocity > 1.1) -> commit
  gc.startDrag(2, 'next', 800, 1000, 1000);
  gc.updateDrag(720, 1020); // dx = -80 -> t ≈ 0.129 in 20ms -> vel ≈ 6.45
  const fastEnd = gc.endDrag()!;
  assert.equal(fastEnd.action, 'commit');
  assert.ok(fastEnd.velocity > 1.1);

  // 3. Tap (< 6px moved) -> commit
  gc.startDrag(3, 'prev', 100, 1000, 2000);
  gc.updateDrag(102, 2050);
  const tapEnd = gc.endDrag()!;
  assert.equal(tapEnd.action, 'commit');
  assert.equal(tapEnd.isTap, true);

  // 4. Cancelled drag clears session
  gc.startDrag(4, 'next', 800, 1000, 3000);
  gc.cancelDrag();
  assert.equal(gc.isDragging(), false);
  assert.equal(gc.endDrag(), null);
});
