import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PageTextureCache, buildPageCacheKey } from '../src/reader/engine/PageTextureCache';
import { PDFPageRenderer } from '../src/reader/engine/PDFPageRenderer';
import { BookLayoutEngine } from '../src/reader/engine/BookLayoutEngine';

function createFakeCanvas(w = 100, h = 140): any {
  return {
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
}

test('PageTextureCache - LRU eviction by entry limit and canvas memory release', () => {
  const cache = new PageTextureCache({ maxEntries: 2, maxBytes: 10_000_000 });

  const c1 = createFakeCanvas(200, 300);
  const c2 = createFakeCanvas(200, 300);
  const c3 = createFakeCanvas(200, 300);

  cache.set({
    key: '1:480:faithful',
    pageNum: 1,
    width: 200,
    height: 300,
    scaleBucket: 480,
    paperMode: 'faithful',
    canvas: c1,
    textContent: null,
    byteSize: 200 * 300 * 4,
  });
  cache.set({
    key: '2:480:faithful',
    pageNum: 2,
    width: 200,
    height: 300,
    scaleBucket: 480,
    paperMode: 'faithful',
    canvas: c2,
    textContent: null,
    byteSize: 200 * 300 * 4,
  });

  // Access page 1 so page 2 becomes LRU
  assert.ok(cache.get('1:480:faithful'));

  // Insert page 3 -> page 2 should be evicted and its canvas zeroed
  cache.set({
    key: '3:480:faithful',
    pageNum: 3,
    width: 200,
    height: 300,
    scaleBucket: 480,
    paperMode: 'faithful',
    canvas: c3,
    textContent: null,
    byteSize: 200 * 300 * 4,
  });

  assert.equal(cache.size, 2);
  assert.equal(cache.has('1:480:faithful'), true);
  assert.equal(cache.has('2:480:faithful'), false);
  assert.equal(c2.width, 0);
  assert.equal(c2.height, 0);
});

test('PageTextureCache - memory byte budget eviction and paper mode invalidation', () => {
  // Budget allows 1 entry of 1000 bytes, inserting second evicts first
  const cache = new PageTextureCache({ maxEntries: 10, maxBytes: 1500 });
  const c1 = createFakeCanvas(10, 10);
  const c2 = createFakeCanvas(10, 10);

  cache.set({
    key: '1:480:faithful',
    pageNum: 1,
    width: 10,
    height: 10,
    scaleBucket: 480,
    paperMode: 'faithful',
    canvas: c1,
    textContent: null,
    byteSize: 1000,
  });
  cache.set({
    key: '2:480:faithful',
    pageNum: 2,
    width: 10,
    height: 10,
    scaleBucket: 480,
    paperMode: 'faithful',
    canvas: c2,
    textContent: null,
    byteSize: 1000,
  });

  assert.equal(cache.size, 1);
  assert.equal(cache.has('2:480:faithful'), true);
  assert.equal(c1.width, 0);

  // Paper mode invalidation
  cache.invalidatePaperMode('printed');
  assert.equal(cache.size, 0);
  assert.equal(c2.width, 0);
});

test('buildPageCacheKey - buckets minor width jitter to prevent thrashing', () => {
  const k1 = buildPageCacheKey(3, 500, 1, 'faithful');
  const k2 = buildPageCacheKey(3, 502, 1, 'faithful');
  assert.equal(k1.key, k2.key);
});

test('PDFPageRenderer - deduplication, cancellation, and paper mode invalidation', async () => {
  const origDocument = (globalThis as any).document;
  (globalThis as any).document = {
    createElement: () => createFakeCanvas(400, 560),
  };

  let renderCalls = 0;
  let cancelledCount = 0;
  let resolveRender!: () => void;

  const mockPdf: any = {
    numPages: 4,
    getPage: async () => ({
      getViewport: ({ scale }: { scale: number }) => ({
        width: 400 * scale,
        height: 560 * scale,
      }),
      render: () => {
        renderCalls++;
        return {
          promise: new Promise<void>((resolve, reject) => {
            resolveRender = resolve;
            setTimeout(resolve, 10);
          }),
          cancel: () => {
            cancelledCount++;
          },
        };
      },
      getTextContent: async () => ({ items: [{ str: 'Sample text' }] }),
    }),
  };

  try {
    const renderer = new PDFPageRenderer(mockPdf);

    // Concurrent requests for the same page deduplicate into a single PDF.js render
    const p1 = renderer.renderPage({ pageNum: 1, targetWidth: 400, dpr: 1, paperMode: 'faithful' });
    const p2 = renderer.renderPage({ pageNum: 1, targetWidth: 400, dpr: 1, paperMode: 'faithful' });
    const [t1, t2] = await Promise.all([p1, p2]);
    assert.equal(t1, t2);
    assert.equal(renderCalls, 1);

    // Paper mode switch invalidates faithful cache
    renderer.setPaperMode('printed');
    assert.equal(renderer.getCached({ pageNum: 1, targetWidth: 400, dpr: 1, paperMode: 'faithful' }), undefined);

    // Cancellation cancels active RenderTask
    const p3 = renderer.renderPage({ pageNum: 2, targetWidth: 400, dpr: 1, paperMode: 'faithful' });
    await new Promise((r) => setTimeout(r, 2));
    renderer.cancelAllActive();
    assert.ok(cancelledCount >= 1);
    resolveRender?.();
    await p3.catch(() => {});

    renderer.destroy();
  } finally {
    (globalThis as any).document = origDocument;
  }
});

test('Real PDF document metadata & pagination check (sample-docs/botanical-field-studies.pdf)', async () => {
  const samplePath = path.resolve(process.cwd(), 'public/sample-docs/botanical-field-studies.pdf');
  assert.equal(fs.existsSync(samplePath), true, 'Sample PDF must exist');

  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const bytes = new Uint8Array(fs.readFileSync(samplePath));
  const doc = await pdfjs.getDocument({ data: bytes, isEvalSupported: false, verbosity: 0 }).promise;

  try {
    assert.ok(doc.numPages >= 2);
    const page1 = await doc.getPage(1);
    const vp = page1.getViewport({ scale: 1.0 });
    const aspectRatio = vp.width / vp.height;

    const dims = BookLayoutEngine.calculateDimensions({
      containerWidth: 1440,
      containerHeight: 800,
      pageAspectRatio: aspectRatio,
      zoom: 1,
      dpr: 1,
    });
    assert.equal(dims.mode, 'desktop-spread');
    assert.ok(dims.pageWidth > 300);

    const spread0 = BookLayoutEngine.getSpread(0, doc.numPages, dims.mode);
    assert.equal(spread0.leftPage, null);
    assert.equal(spread0.rightPage, 1);

    const spread1 = BookLayoutEngine.getSpread(1, doc.numPages, dims.mode);
    assert.equal(spread1.leftPage, 2);
  } finally {
    await doc.destroy();
  }
});
