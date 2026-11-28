import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFPageRenderer } from '../src/reader/engine/PDFPageRenderer';
import { PageCurlEngine } from '../src/reader/engine/PageCurlEngine';

function createTrackableCanvas(created: any[], w = 400, h = 560): any {
  const c: any = {
    width: w,
    height: h,
    getContext: () => ({
      fillStyle: '',
      fillRect: () => {},
      drawImage: () => {},
      save: () => {},
      restore: () => {},
      createRadialGradient: () => ({ addColorStop: () => {} }),
      createPattern: () => null,
      getImageData: () => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: () => {},
    }),
  };
  created.push(c);
  return c;
}

test('Phase 5 Hardening - stale async render cannot populate cache after setPaperMode', async () => {
  const origDoc = (globalThis as any).document;
  const createdCanvases: any[] = [];
  (globalThis as any).document = {
    createElement: () => createTrackableCanvas(createdCanvases),
  };

  let resolveTask!: () => void;
  const mockPdf: any = {
    numPages: 4,
    getPage: async () => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 400 * scale, height: 560 * scale }),
      render: () => ({
        promise: new Promise<void>((resolve) => {
          resolveTask = resolve;
        }),
        cancel: () => {},
      }),
      getTextContent: async () => ({ items: [] }),
      cleanup: () => {},
    }),
  };

  try {
    const renderer = new PDFPageRenderer(mockPdf);
    const pendingFaithful = renderer.renderPage({
      pageNum: 1,
      targetWidth: 400,
      dpr: 1,
      paperMode: 'faithful',
    });

    // Wait a tick so executeRender starts and holds renderTask
    await new Promise((r) => setTimeout(r, 5));

    // Switch paper mode while faithful render is still in flight
    renderer.setPaperMode('printed');

    // Resolve the stale faithful render task
    resolveTask();
    await pendingFaithful;

    // Stale faithful texture must NOT be present in cache
    assert.equal(
      renderer.getCached({ pageNum: 1, targetWidth: 400, dpr: 1, paperMode: 'faithful' }),
      undefined
    );
    assert.equal(renderer.getCache().size, 0);
    renderer.destroy();
  } finally {
    (globalThis as any).document = origDoc;
  }
});

test('Phase 5 Hardening - cancelled printed render zeroes offscreen canvases and calls page.cleanup', async () => {
  const origDoc = (globalThis as any).document;
  const createdCanvases: any[] = [];
  (globalThis as any).document = {
    createElement: () => createTrackableCanvas(createdCanvases),
  };

  let cleanupCount = 0;
  let rejectTask!: (err: any) => void;
  const mockPdf: any = {
    numPages: 2,
    getPage: async () => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 400 * scale, height: 560 * scale }),
      render: () => ({
        promise: new Promise<void>((_res, rej) => {
          rejectTask = rej;
        }),
        cancel: () => {
          const err = new Error('Cancelled');
          err.name = 'RenderingCancelledException';
          rejectTask(err);
        },
      }),
      getTextContent: async () => ({ items: [] }),
      cleanup: () => {
        cleanupCount++;
      },
    }),
  };

  try {
    const renderer = new PDFPageRenderer(mockPdf);
    const p = renderer.renderPage({
      pageNum: 1,
      targetWidth: 400,
      dpr: 1,
      paperMode: 'printed',
    });

    await new Promise((r) => setTimeout(r, 5));
    renderer.cancelAllActive();
    await p.catch(() => {});

    for (const c of createdCanvases) {
      assert.equal(c.width, 0, 'Cancelled canvas width must be zeroed');
      assert.equal(c.height, 0, 'Cancelled canvas height must be zeroed');
    }
    assert.equal(cleanupCount, 1);
    renderer.destroy();
  } finally {
    (globalThis as any).document = origDoc;
  }
});

test('Phase 5 Hardening - PageCurlEngine reuses frame buffer across animation updates', () => {
  const engine = new PageCurlEngine();
  engine.startTurn('next', 0, 6, 0);
  const f1 = engine.updateProgress(0.25);
  const f2 = engine.updateProgress(0.5);
  assert.ok(f1 && f2);
  assert.equal(f1, f2, 'updateProgress must reuse pre-allocated CurlFrameState buffer');
  assert.equal(f1.strips, f2.strips);
  engine.clearTurn();
});
