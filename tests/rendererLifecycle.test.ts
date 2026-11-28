import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PDFPageRenderer,
  RendererDestroyedError,
  isCancellationOrTeardownError,
} from '../src/reader/engine/PDFPageRenderer';

function createMockCanvas(created: any[], w = 400, h = 560): any {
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

test('Renderer Lifecycle - destroying renderer while render is pending rejects with RendererDestroyedError and cleans cache', async () => {
  const origDoc = (globalThis as any).document;
  const createdCanvases: any[] = [];
  (globalThis as any).document = {
    createElement: () => createMockCanvas(createdCanvases),
  };

  let rejectTask!: (err: any) => void;
  const mockPdf: any = {
    numPages: 5,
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
      cleanup: () => {},
    }),
  };

  try {
    const r1 = new PDFPageRenderer(mockPdf);
    assert.equal(r1.isDestroyed(), false);

    // Start render on r1, then destroy r1 mid-flight (simulating StrictMode / unmount)
    const pending = r1.renderPage({ pageNum: 1, targetWidth: 400, dpr: 1, paperMode: 'faithful' });
    await new Promise((r) => setTimeout(r, 5));
    r1.destroy();
    // Idempotent second destroy must not throw
    r1.destroy();

    assert.equal(r1.isDestroyed(), true);
    assert.equal(r1.getCache().size, 0);

    let caught: unknown = null;
    try {
      await pending;
    } catch (e) {
      caught = e;
    }
    assert.ok(isCancellationOrTeardownError(caught), 'Pending render teardown must be classified as cancellation/teardown');

    // Subsequent call on obsolete r1 throws RendererDestroyedError
    await assert.rejects(
      () => r1.renderPage({ pageNum: 2, targetWidth: 400, dpr: 1, paperMode: 'faithful' }),
      (err: any) => err instanceof RendererDestroyedError && isCancellationOrTeardownError(err)
    );

    // New renderer r2 created for remount works cleanly
    const mockPdfLive: any = {
      numPages: 5,
      getPage: async () => ({
        getViewport: ({ scale }: { scale: number }) => ({ width: 400 * scale, height: 560 * scale }),
        render: () => ({ promise: Promise.resolve(), cancel: () => {} }),
        getTextContent: async () => ({ items: [{ str: 'Live' }] }),
        cleanup: () => {},
      }),
    };
    const r2 = new PDFPageRenderer(mockPdfLive);
    const tex = await r2.renderPage({ pageNum: 1, targetWidth: 400, dpr: 1, paperMode: 'faithful' });
    assert.equal(tex.pageNum, 1);
    assert.equal(r2.getCache().size, 1);
    r2.destroy();
  } finally {
    (globalThis as any).document = origDoc;
  }
});

test('Renderer Lifecycle - genuine PDF rendering failures are NOT suppressed as teardown errors', () => {
  const genuineErr = new Error('Corrupted PDF stream');
  genuineErr.name = 'InvalidPDFException';
  assert.equal(isCancellationOrTeardownError(genuineErr), false);

  const cancelErr = new Error('Cancelled');
  cancelErr.name = 'RenderingCancelledException';
  assert.equal(isCancellationOrTeardownError(cancelErr), true);

  const destroyedErr = new RendererDestroyedError();
  assert.equal(isCancellationOrTeardownError(destroyedErr), true);
});
