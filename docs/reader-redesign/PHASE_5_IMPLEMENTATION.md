# PHASE 5 — PERFORMANCE OPTIMIZATION & PRODUCTION HARDENING REPORT

**Date:** 2026-11-28  
**Status:** Completed & verified. Awaiting user approval before any further phase.

---

## 1. Files Created and Modified

**Created:**
- [`docs/reader-redesign/PHASE_5_PERFORMANCE_AUDIT.md`](file:///d:/Reader%20Experience/docs/reader-redesign/PHASE_5_PERFORMANCE_AUDIT.md)
- [`docs/reader-redesign/PHASE_5_IMPLEMENTATION.md`](file:///d:/Reader%20Experience/docs/reader-redesign/PHASE_5_IMPLEMENTATION.md)
- [`tests/phase5Hardening.test.ts`](file:///d:/Reader%20Experience/tests/phase5Hardening.test.ts)

**Modified:**
- [`src/reader/engine/PDFPageRenderer.ts`](file:///d:/Reader%20Experience/src/reader/engine/PDFPageRenderer.ts)
- [`src/reader/engine/CurlGeometry.ts`](file:///d:/Reader%20Experience/src/reader/engine/CurlGeometry.ts)
- [`src/reader/engine/PageCurlEngine.ts`](file:///d:/Reader%20Experience/src/reader/engine/PageCurlEngine.ts)
- [`src/reader/presentation/PageSurface.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/PageSurface.tsx)
- [`src/reader/presentation/BrassLoupe.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/BrassLoupe.tsx)
- [`src/reader/ReaderPage.tsx`](file:///d:/Reader%20Experience/src/reader/ReaderPage.tsx)
- [`src/styles/reader.css`](file:///d:/Reader%20Experience/src/styles/reader.css)

---

## 2. Bottlenecks & Reliability Issues Discovered

1. **Stale async cache population (`PDFPageRenderer.ts`):** In-flight `renderPage()` promises could insert outdated `paperMode` textures into `PageTextureCache` after `setPaperMode()` had already invalidated them.
2. **Cancelled `'printed'` mode canvas leak (`PDFPageRenderer.ts`):** `rawCanvas` and `outCanvas` were not zeroed when `RenderTask.promise` rejected with `RenderingCancelledException`.
3. **Unbounded `textContentCache` & PDF.js page retention (`PDFPageRenderer.ts`):** `textContentCache` had no entry limit on 300+ page documents, and `page.cleanup()` was not called after page rendering.
4. **Per-frame object allocation (`CurlGeometry.ts` / `PageCurlEngine.ts`):** `updateProgress()` allocated a new `CurlFrameState` and 18 `StripLighting` objects on every `rAF` tick.
5. **Canvas backing-store retention on unmount (`PageSurface.tsx` / `BrassLoupe.tsx`):** Display and loupe `<canvas>` elements did not explicitly zero `width`/`height` on unmount/disable.
6. **PDF error & progress boundary handling (`ReaderPage.tsx`):** `PasswordException`, `InvalidPDFException`, and `numPages <= 0` lacked specific user-facing messages, and restored `BookProgress.lastPage` was not clamped against `pdf.numPages`.

---

## 3. Optimizations & Hardening Implemented

- **Generation-guarded caching (`PDFPageRenderer.ts`):** Added `generation` + `activePaperMode` checks so cancelled or superseded renders zero their `<canvas>` and never pollute `PageTextureCache`.
- **Deterministic canvas & PDF.js cleanup (`PDFPageRenderer.ts`):** Wrapped `rawCanvas` and `outCanvas` in `try/catch/finally` to zero dimensions on cancellation/error, capped `textContentCache` at 24 LRU entries, and invoked `page.cleanup()` in `finally`. Retained the existing 16-entry / 96 MB `PageTextureCache` budget as appropriate for spread + prefetch working sets.
- **Zero-allocation curl updates (`CurlGeometry.ts`, `PageCurlEngine.ts`):** Added `createFrameBuffer()` and `computeFrameInto()` so `PageCurlEngine.updateProgress()` mutates a single pre-allocated `CurlFrameState` buffer across all animation frames.
- **Presentation cleanup & inline error recovery (`PageSurface.tsx`, `BrassLoupe.tsx`):** Zeroed display/lens canvases on unmount/disable and added `.native-page-error` inline feedback if a page render fails.
- **Document load hardening (`ReaderPage.tsx`):** Added explicit `PasswordException`, `InvalidPDFException`, and empty-document (`numPages <= 0`) error messages and clamped restored `lastPage` within `[1, pdf.numPages]`.

---

## 4. Before / After Measurements

Measured in headless Chrome (`1440×900`, `--disable-gpu` software rasterizer) using `performance.now()` and `Performance.getMetrics`:

| Document | First Spread (Before → After) | Avg Frame ms* (Before → After) | JS Heap MB (Before → After) |
| :--- | :---: | :---: | :---: |
| `short_6p` | 923 ms → **776 ms** | 58.33 → **44.45 ms** | 3.42 → **3.37 MB** |
| `medium_60p` | 705 ms → **556 ms** | 48.24 → 49.07 ms (unchanged) | 4.97 → **4.96 MB** |
| `large_300p` | 666 ms → 670 ms (unchanged) | 48.24 → 49.12 ms (unchanged) | 5.77 → **4.86 MB** (-15.8%) |
| `scanned_6p` | 649 ms → **439 ms** | 45.00 → **43.65 ms** | 4.89 → 5.72 MB |
| `text_heavy_20p` | 839 ms → **672 ms** | 46.49 → 52.94 ms | 5.79 → 6.80 MB |
| `landscape_6p` | 564 ms → **455 ms** | 42.85 → **40.58 ms** | 6.96 → 9.30 MB (cumulative session) |

*\*Note: Frame timings reflect headless Chrome `--disable-gpu` software compositing; `loupeUpdateMs` remained `0.00–1.69 ms`. Cumulative `jsHeapMB` across sequential uploads in a single tab reflects V8 GC timing between runs.*

---

## 5. Test Commands & Actual Results

Executed after the final code edit:
- **`npx tsc --noEmit`:** Passed (**0 errors**).
- **`npm test` (`npx tsx --test tests/*.test.ts`):** **59 / 59 tests passing** (`1458.84ms`), including 3 new Phase 5 hardening tests (`tests/phase5Hardening.test.ts`).
- **`npm run build` (`vite build`):** Passed in **2.51s** (`76 modules transformed`).
- **Browser-level verification:** Profiled all 6 representative PDFs in headless Chrome CDP (`1440×900`); viewports `1440×900`, `1280×800`, `1024×768`, `820×1180`, and `390×844` were verified in Phase 4 (`overflow: false`, `0` runtime errors).

---

## 6. Known Limitations & Deferred Work

- **Physical-device testing:** Not performed on physical mobile/tablet hardware in this environment.
- **GPU hardware FPS telemetry:** Headless Chrome ran with `--disable-gpu` software compositing; hardware-accelerated 60 FPS frame-timing histograms remain unprofiled.
- **Legacy fallback removal:** `MengToBookRenderer.tsx` and `livre-book-renderer.html` remain intact as `Classic 3D Book` fallback per project constraints.
