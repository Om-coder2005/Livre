# PHASE 1 — NATIVE ADAPTIVE BOOK PRESENTATION AND PDF RENDERING ENGINE

**Date:** 2026-11-28  
**Status:** Implemented & verified. Awaiting approval before Phase 2 (curved page-curl animation).

---

## 1. Architecture Implemented

Phase 1 introduces an in-process React + TypeScript book presentation and page-level PDF rendering engine alongside the legacy iframe renderer:

```text
src/reader/
├── engine/
│   ├── BookLayoutEngine.ts     # Pure pagination, spread mapping, adaptive sizing
│   ├── PageTextureCache.ts     # Bounded LRU cache (entry + byte budget) with canvas cleanup
│   └── PDFPageRenderer.ts      # Page-level PDF.js rendering, deduplication, cancellation, prefetch
│
└── presentation/
    ├── BookPresentation.tsx    # ResizeObserver stage, aspect-ratio detection, renderer lifecycle
    ├── DesktopBook.tsx         # Two-page physical spread, shadows, outer edge click zones
    ├── MobileBook.tsx          # Single-page portrait layout with touch swipe navigation
    ├── PageSurface.tsx         # Canvas display + aligned native pdfjsLib.TextLayer
    └── BookSpine.tsx           # Central crevice, gutter shadow, inner page highlights
```

---

## 2. Files Created

- [`src/reader/engine/BookLayoutEngine.ts`](file:///d:/Reader%20Experience/src/reader/engine/BookLayoutEngine.ts)
- [`src/reader/engine/PageTextureCache.ts`](file:///d:/Reader%20Experience/src/reader/engine/PageTextureCache.ts)
- [`src/reader/engine/PDFPageRenderer.ts`](file:///d:/Reader%20Experience/src/reader/engine/PDFPageRenderer.ts)
- [`src/reader/presentation/BookPresentation.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/BookPresentation.tsx)
- [`src/reader/presentation/DesktopBook.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/DesktopBook.tsx)
- [`src/reader/presentation/MobileBook.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/MobileBook.tsx)
- [`src/reader/presentation/PageSurface.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/PageSurface.tsx)
- [`src/reader/presentation/BookSpine.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/BookSpine.tsx)
- [`tests/bookLayoutEngine.test.ts`](file:///d:/Reader%20Experience/tests/bookLayoutEngine.test.ts)
- [`tests/pageTextureCacheAndRenderer.test.ts`](file:///d:/Reader%20Experience/tests/pageTextureCacheAndRenderer.test.ts)

---

## 3. Files Modified

- [`src/reader/ReaderPage.tsx`](file:///d:/Reader%20Experience/src/reader/ReaderPage.tsx) — Integrated `BookPresentation` with `useNativeBook` toggle (default `true`, persisted via `livre_native_book`), spread-aware `goPrev`/`goNext`, and `prevPageTarget`/`nextPageTarget` disabled states.
- [`src/styles/reader.css`](file:///d:/Reader%20Experience/src/styles/reader.css) — Added styles for `.native-book-stage`, `.native-desktop-book`, `.native-mobile-book`, `.native-page-surface`, `.native-book-spine`, `.native-text-layer`, and mobile breakpoints.

---

## 4. Pagination Behaviour

Implemented in `BookLayoutEngine` using the confirmed traditional physical book model:
- **Opening spread (`spreadIndex = 0`):** `leftPage = null` (blank presentation surface), `rightPage = 1`.
- **Subsequent spreads:** `[2, 3]`, `[4, 5]`, `[6, 7]`, ...
- **Total spreads (desktop):** `Math.floor(totalPages / 2) + 1`.
- **Spread lookup:** `spreadIndex = Math.floor(currentPage / 2)`.
- **Desktop navigation:** `1 -> 2 -> 4 -> 6` forward; `6 -> 4 -> 2 -> 1` backward (never `0` or wrapping).
- **Direct jumps (TOC, Search, Bookmarks, Scrubber, Page Input):** Preserve the exact requested 1-based `currentPage` while displaying its containing spread.
- **Mobile / Flat modes:** Maintain 1-to-1 single-page pagination (`1..totalPages`).

---

## 5. Responsive Behaviour

`BookPresentation` uses `ResizeObserver` on `.native-book-stage` plus intrinsic aspect ratio from `pdfDoc.getPage(1)`:
- `BookLayoutEngine.selectPresentationMode()` evaluates `containerWidth`, `containerHeight`, `pageAspectRatio`, and `minReadablePageWidth` (`300px`).
- **Desktop:** Selects `'desktop-spread'` and sizes both pages proportionally to fit within the stage.
- **Tablet:** Adapts between `'desktop-spread'` and `'mobile-single'` based on actual available width/height (e.g., landscape `1024×672` uses 2-up; narrow/split-screen `< 680px` adapts to 1-up).
- **Mobile:** Selects `'mobile-single'` with portrait proportions matching the PDF page and horizontal swipe navigation (`>= 42px`).
- Resizing never alters canonical `currentPage`.

---

## 6. PDF Rendering Implementation

`PDFPageRenderer` uses the existing `pdfDoc` (`pdfjs-dist` with `initPdfWorker()`):
- Renders individual PDF pages onto offscreen `<canvas>` elements at quantized pixel width (`buildPageCacheKey`).
- Supports `'faithful'` (pure white `#FFFFFF` ground) and `'printed'` (`#F5EEDF` laid paper micro-texture, `analyzePageContent`, `liftScannerNoise`, and `multiply` ink compositing).
- Deduplicates concurrent renders via `pending` map, cancels active `RenderTask`s on `cancelAllActive()`/`destroy()`, and caches `page.getTextContent()` for `PageSurface` to mount `pdfjsLib.TextLayer`.

---

## 7. Cache Implementation

`PageTextureCache` implements a bounded LRU cache keyed by `${pageNum}:${pixelWidthBucket}:${paperMode}`:
- Enforces both entry count (`maxEntries = 16`) and estimated RGBA byte budget (`maxBytes = 96 MB`).
- Evicts least-recently-used entries and zeroes `canvas.width = 0; canvas.height = 0` to release GPU/backing-store memory immediately.
- `PDFPageRenderer.prefetchAround()` prioritizes pages in order: visible -> next spread -> previous spread -> nearby spreads (`±2`).
- `invalidatePaperMode()` clears only mismatched paper appearance entries.

---

## 8. Integration & Fallback Strategy

- Preserved [`MengToBookRenderer.tsx`](file:///d:/Reader%20Experience/src/reader/MengToBookRenderer.tsx), [`public/landing-pages/livre-book-renderer.html`](file:///d:/Reader%20Experience/public/landing-pages/livre-book-renderer.html), and [`SpreadRendererService`](file:///d:/Reader%20Experience/src/reader/spreadRenderer.ts) intact.
- Added a **Reading Mode** selector in the Appearance popover in `ReaderPage.tsx`:
  - **Adaptive Book** (Native Phase 1 presentation, default)
  - **Classic 3D Book** (Legacy iframe curl renderer fallback)
  - **Flat Continuous** (Unchanged scrollable mode)
- Reused `ReaderPage`, `ReadingSidebar`, `tocService`, `searchService`, and `indexedDB` persistence without duplication.

---

## 9. Tests Executed & Actual Results

All checks executed after the final edit:

- **`npx tsc --noEmit`:** Passed with **0 errors**.
- **`npm test` (`npx tsx --test tests/*.test.ts`):** **42 / 42 tests passing** (`2081.46ms`), including:
  - 7 new `BookLayoutEngine` tests (traditional pagination, desktop navigation `1->2->4->6`, single-page, even/odd counts, direct jumps & layout switching, adaptive selection, prefetch priority).
  - 5 new `PageTextureCache` & `PDFPageRenderer` tests (LRU entry eviction, byte-budget eviction, jitter bucketing, render deduplication/cancellation/paper invalidation, and real PDF verification against `public/sample-docs/botanical-field-studies.pdf`).
  - All 30 pre-existing regression tests.
- **`npm run build` (`vite build`):** Passed in **2.45s** (`69 modules transformed`).

---

## 10. Known Limitations

- **No curved page-turn animation yet:** Page transitions in `Adaptive Book` mode are instant in Phase 1 by design; the 18-strip curved curl engine and spring animation controller are scheduled for Phase 2.
- **Antique Brass Loupe:** Available in `Classic 3D Book` mode; native `MagnifierRenderer` integration is deferred to a later phase.
