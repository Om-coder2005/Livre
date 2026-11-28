import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFPageRenderer } from '../src/reader/engine/PDFPageRenderer';

test('Printed Mode - paper treatment is applied once and cached without double-application', async () => {
  const origDoc = (globalThis as any).document;
  let fillCalls: string[] = [];
  let compositeOps: string[] = [];

  (globalThis as any).document = {
    createElement: () => {
      const c: any = {
        width: 400,
        height: 560,
        getContext: () => ({
          set fillStyle(v: string) {
            fillCalls.push(v);
          },
          get fillStyle() {
            return '';
          },
          set globalCompositeOperation(v: string) {
            compositeOps.push(v);
          },
          get globalCompositeOperation() {
            return 'source-over';
          },
          fillRect: () => {},
          drawImage: () => {},
          save: () => {},
          restore: () => {},
          createRadialGradient: () => ({ addColorStop: () => {} }),
          createPattern: () => null,
          getImageData: () => ({ data: new Uint8ClampedArray(16 * 16 * 4).fill(255) }),
          putImageData: () => {},
        }),
      };
      return c;
    },
  };

  let pdfRenderCount = 0;
  const mockPdf: any = {
    numPages: 4,
    getPage: async () => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 400 * scale, height: 560 * scale }),
      render: () => {
        pdfRenderCount++;
        return { promise: Promise.resolve(), cancel: () => {} };
      },
      getTextContent: async () => ({ items: [] }),
      cleanup: () => {},
    }),
  };

  try {
    const renderer = new PDFPageRenderer(mockPdf);

    // 1. Render page 1 in printed mode
    const tex1 = await renderer.renderPage({
      pageNum: 1,
      targetWidth: 400,
      dpr: 1,
      paperMode: 'printed',
    });

    assert.equal(pdfRenderCount, 1);
    assert.ok(fillCalls.includes('#F5EEDF'), 'Printed mode must apply #F5EEDF paper ground');
    assert.ok(compositeOps.includes('multiply'), 'Printed mode must multiply ink once');

    // 2. Subsequent getCached / renderPage must return cached texture with 0 additional renders
    const prevFillCount = fillCalls.length;
    const tex2 = await renderer.renderPage({
      pageNum: 1,
      targetWidth: 400,
      dpr: 1,
      paperMode: 'printed',
    });

    assert.equal(tex1, tex2);
    assert.equal(pdfRenderCount, 1);
    assert.equal(fillCalls.length, prevFillCount, 'Cached printed texture must not re-apply paper ground');

    // 3. Faithful mode uses separate cache entry and pure #FFFFFF fill
    fillCalls = [];
    const texFaithful = await renderer.renderPage({
      pageNum: 1,
      targetWidth: 400,
      dpr: 1,
      paperMode: 'faithful',
    });
    assert.notEqual(texFaithful, tex1);
    assert.ok(fillCalls.includes('#FFFFFF'));
    assert.equal(fillCalls.includes('#F5EEDF'), false);

    renderer.destroy();
  } finally {
    (globalThis as any).document = origDoc;
  }
});
