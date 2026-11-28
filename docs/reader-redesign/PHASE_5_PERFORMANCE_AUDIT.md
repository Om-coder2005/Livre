# PHASE 5 — PERFORMANCE AUDIT & REPRODUCIBLE BASELINE

**Date:** 2026-11-28  
**Scope:** Pre-optimization audit of Livre's native Adaptive Book rendering pipeline, cache lifecycle, animation loop, magnifier, memory retention, and error handling.

---

## 1. Current Rendering Pipeline

1. `ReaderPage.tsx` reads `book.fileBlob.arrayBuffer()` from IndexedDB (`livre-db` v2) and initializes `pdfjsLib.getDocument({ data, isEvalSupported: false })`.
2. `BookPresentation.tsx` instantiates `PDFPageRenderer` once per `pdfDoc` and observes container dimensions via `ResizeObserver` + `BookLayoutEngine`.
3. `PageSurface.tsx` checks `PDFPageRenderer.getCached()`, renders missing pages onto an offscreen `<canvas>` (applying `'faithful'` or `'printed'` paper treatment), paints onto a display `<canvas>`, and mounts `pdfjsLib.TextLayer`.
4. `PDFPageRenderer.prefetchAround()` schedules speculative renders in priority order: visible → next spread → previous spread → nearby (`±2` spreads).

---

## 2. Page-Texture Cache Lifecycle & Eviction Behaviour

`PageTextureCache` ([`src/reader/engine/PageTextureCache.ts`](file:///d:/Reader%20Experience/src/reader/engine/PageTextureCache.ts)) maintains a `Map<string, CachedPageTexture>` keyed by `${pageNum}:${pixelWidthBucket}:${paperMode}`:
- **Budgets:** `maxEntries = 16`, `maxBytes = 96 MB` (`width * height * 4`).
- **Eviction:** LRU promotion on `get()`, evicting oldest entry when `size > 16` or `totalBytes > 96 MB`, zeroing `canvas.width = 0; canvas.height = 0`.
- **Gap identified:** `PDFPageRenderer.renderPage()` does not verify whether `paperMode` changed while an async `executeRender()` was in flight, allowing a stale `oldMode` texture to be inserted into `PageTextureCache` after `setPaperMode()` already invalidated that mode.

---

## 3. Canvas Allocation, Reuse & Cleanup

- `PDFPageRenderer.executeRender()` allocates `outCanvas` (and `rawCanvas` in `'printed'` mode).
  - **Gap identified:** If `task.promise` rejects (e.g. `RenderingCancelledException`), `rawCanvas` and `outCanvas` are not zeroed in a `finally`/`catch` path.
- `PageSurface.tsx` reuses a single `<canvas>` ref while mounted, but does not zero `width`/`height` on unmount.
- `BrassLoupe.tsx` reuses a single `<canvas>` ref without per-frame allocation, but does not explicitly zero `width`/`height` when disabled or unmounted.

---

## 4. PDF.js Document, Page & Worker Lifecycle

- `initPdfWorker()` initializes `pdfjsLib.GlobalWorkerOptions.workerSrc` idempotently.
- `ReaderPage.tsx` cancels `loadingTaskRef` and destroys `pdfDocRef` on unmount.
- **Gap identified:** `PDFPageRenderer.textContentCache` is an unbounded `Map<number, any>` that retains extracted `TextContent` for every visited page until document close. Also, `page.cleanup()` is not called after page rendering/text extraction.

---

## 5. Page-Turn Animation & `requestAnimationFrame` Behaviour

- `AnimationController.ts` runs a single `rAF` loop with `dt <= 0.032s` clamping and damped spring physics, mutating CSS custom properties (`--tt`, `--td`, `--shade`, `--lit`, `--a1`, `--a2`) directly on DOM refs with zero React re-renders per frame.
- `CurlGeometry.computeFrame()` allocates a new `CurlFrameState` and 18 `StripLighting` objects per frame; providing a buffer-reusing `computeFrameInto()` eliminates per-frame GC churn.

---

## 6. Magnifier Rendering Frequency & Cache-Miss Behaviour

- `MagnifierRenderer.renderLens()` samples directly from cached `PageTextureCache` canvases via `ctx.drawImage()`.
- Measured update cost is `0.00–0.59 ms` per movement.
- Cache misses trigger async `renderPage()` with a `cancelled` guard so unmounted/disabled states do not draw stale content.

---

## 7. Memory-Retention Risks

| Risk | Classification | Root Cause |
| :--- | :--- | :--- |
| Cancelled render canvas leak (`'printed'` mode) | Concrete code defect | `rawCanvas` / `outCanvas` not zeroed on `RenderingCancelledException` |
| Unbounded `textContentCache` on 300+ page PDFs | Concrete retention risk | `Map<number, any>` has no entry cap |
| Stale `paperMode` insertion into `PageTextureCache` | Concrete race condition | In-flight `executeRender` lacks generation/mode check |
| Display & loupe canvas backing stores on unmount | Minor retention risk | Canvas `width`/`height` not zeroed in unmount cleanup |

---

## 8. Existing Error Handling & Recovery

- `ReaderPage.tsx` catches `getDocument` errors and displays a fallback screen, but does not distinguish `PasswordException`, `InvalidPDFException`, or `numPages === 0`, and does not clamp restored `BookProgress.lastPage` against `pdf.numPages`.
- `PageSurface.tsx` logs non-cancellation render errors to `console.warn` without displaying an inline error state on the page surface.

---

## 9. Current Automated Test Coverage

- **56 / 56** tests passing (`npx tsx --test tests/*.test.ts`), `npx tsc --noEmit` (0 errors), `npm run build` (clean).

---

## 10. Reproducible Baseline Measurements

Measured in headless Chrome (`1440×900`, `--disable-gpu` software compositing) against the Phase 4 `dist/` build using `performance.now()` and `Performance.getMetrics`:

| Document | Pages | Size (KB) | Dimensions | First Spread (ms) | Turn Duration (ms) | Avg Frame (ms)* | Worst Frame (ms)* | Loupe Update (ms) | JS Heap (MB) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `short_6p` | 6 | 2.0 | 612×792 | 923 | 962 | 58.33 | 116.60 | 0.00 | 3.42 |
| `medium_60p` | 60 | 17.1 | 612×792 | 705 | 951 | 48.24 | 83.30 | 0.00 | 4.97 |
| `large_300p` | 300 | 85.6 | 612×792 | 666 | 952 | 48.24 | 66.70 | 0.00 | 5.77 |
| `scanned_6p` | 6 | 6.1 | 612×792 | 649 | 952 | 45.00 | 83.30 | 0.00 | 4.89 |
| `text_heavy_20p` | 20 | 79.8 | 612×792 | 839 | 953 | 46.49 | 83.30 | 0.00 | 5.79 |
| `landscape_6p` | 6 | 2.0 | 792×612 | 564 | 966 | 42.85 | 66.70 | 0.59 | 6.96 |

*\*Note: Frame timings reflect headless Chrome `--disable-gpu` software rasterization (~18–22 FPS), not GPU-accelerated hardware FPS.*
