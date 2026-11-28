import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MagnifierRenderer, DEFAULT_LOUPE_MAGNIFICATION } from '../src/reader/engine/MagnifierRenderer';
import { BookLayoutEngine } from '../src/reader/engine/BookLayoutEngine';

test('MagnifierRenderer - sizing, resting position, and edge clamping', () => {
  const size = MagnifierRenderer.computeLoupeSize(1000);
  assert.ok(size >= 124 && size <= 176);

  const rest = MagnifierRenderer.getDefaultPosition(1000, 700);
  assert.ok(rest.x > 700 && rest.x < 1000);
  assert.ok(rest.y > 450 && rest.y < 700);

  // Clamp far negative / far positive coordinates
  const clampedMin = MagnifierRenderer.clampPosition(-500, -500, 1000, 700, size);
  const clampedMax = MagnifierRenderer.clampPosition(2500, 2500, 1000, 700, size);
  assert.ok(clampedMin.x > -50 && clampedMin.y > -50);
  assert.ok(clampedMax.x < 1050 && clampedMax.y < 750);
});

test('MagnifierRenderer - renderLens draws from cached page canvases without DOM cloning', () => {
  const drawCalls: any[] = [];
  const lensCanvas: any = { width: 0, height: 0 };
  const fakeCtx: any = {
    canvas: lensCanvas,
    fillStyle: '',
    save: () => {},
    restore: () => {},
    clearRect: () => {},
    fillRect: () => {},
    createLinearGradient: () => ({ addColorStop: () => {} }),
    drawImage: (...args: any[]) => drawCalls.push(args),
  };

  const fakePageCanvas: any = { width: 500, height: 700 };
  const leftTex: any = { pageNum: 2, canvas: fakePageCanvas };
  const rightTex: any = { pageNum: 3, canvas: fakePageCanvas };

  // Straddling center spine (x = 500 = pageWidth) should sample BOTH left and right textures
  MagnifierRenderer.renderLens({
    ctx: fakeCtx,
    lensCssSize: 140,
    dpr: 1,
    centerX: 500,
    centerY: 350,
    pageWidth: 500,
    pageHeight: 700,
    magnification: DEFAULT_LOUPE_MAGNIFICATION,
    paperMode: 'printed',
    leftTexture: leftTex,
    rightTexture: rightTex,
  });

  assert.equal(lensCanvas.width, 140);
  assert.equal(lensCanvas.height, 140);
  assert.equal(drawCalls.length, 2, 'Straddling spine must draw both left and right page slices');
});

test('Tablet & Responsive Presentation Selection - portrait tablets adapt to single page', () => {
  // Desktop & Landscape Tablets -> two-page spread
  for (const [w, h] of [
    [1440, 900],
    [1280, 800],
    [1180, 820],
    [1024, 768],
  ]) {
    assert.equal(
      BookLayoutEngine.selectPresentationMode({
        containerWidth: w,
        containerHeight: h - 96,
        pageAspectRatio: 0.707,
      }),
      'desktop-spread',
      `Expected desktop-spread for ${w}x${h}`
    );
  }

  // Portrait Tablets & Mobile -> single-page presentation for comfortable readability
  for (const [w, h] of [
    [820, 1180],
    [768, 1024],
    [390, 844],
    [360, 800],
  ]) {
    assert.equal(
      BookLayoutEngine.selectPresentationMode({
        containerWidth: w,
        containerHeight: h - 96,
        pageAspectRatio: 0.707,
      }),
      'mobile-single',
      `Expected mobile-single for ${w}x${h}`
    );
  }
});
