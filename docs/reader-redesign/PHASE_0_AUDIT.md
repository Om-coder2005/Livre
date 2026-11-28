# PHASE 0 — LIVRE READER ARCHITECTURE AUDIT

**Date:** 2026-11-27  
**Scope:** Read-only architectural audit of Livre's PDF reader, Meng To Sketchbook reference implementation, and design plan for upgrading the reading experience into an adaptive, in-process React/TypeScript digital book reader.  
**Baseline Verification:** `npx tsc --noEmit` (0 errors) · `npm test` (30/30 passing in ~456ms).

---

## 1. Current Reader Architecture

Livre is a local-first React 18 + TypeScript + Vite web application using `pdfjs-dist` (`^4.2.67`) and `idb` (`^8.0.0`) with zero backend dependencies.

In the current implementation, `ReaderPage` ([`src/reader/ReaderPage.tsx`](file:///d:/Reader%20Experience/src/reader/ReaderPage.tsx)) acts as the top-level orchestrator for the `/reader/:bookId` route. It manages:

- **Document lifecycle:** Fetches `LivreBook` and its `Blob` from IndexedDB (`livre-db` v2), initializes `pdfjsLib.getDocument({ data, isEvalSupported: false })`, and cleans up tasks/caches on unmount.
- **View switching:** Toggles between `viewMode === 'book'` (rendered via [`MengToBookRenderer`](file:///d:/Reader%20Experience/src/reader/MengToBookRenderer.tsx)) and `viewMode === 'flat'` (a single scrollable canvas + `pdfjsLib.TextLayer` rendered directly into `containerRef`).
- **Reading tools:** Coordinates [`ReadingSidebar`](file:///d:/Reader%20Experience/src/reader/ReadingSidebar.tsx) (Table of Contents, Bookmarks, Full-Document Search), the top parchment toolbar, appearance/info popovers, and the bottom navigation/scrubber bar.
- **Iframe bridge (`book` mode):** `MengToBookRenderer` mounts an `<iframe>` loading [`public/landing-pages/livre-book-renderer.html`](file:///d:/Reader%20Experience/public/landing-pages/livre-book-renderer.html) and communicates over `window.postMessage` using `LIVRE_*` events. Spreads are rendered offscreen in [`SpreadRendererService`](file:///d:/Reader%20Experience/src/reader/spreadRenderer.ts) as `1760×1240` JPEG Data URLs and serialized across the iframe boundary alongside sanitized `TextLayer` HTML strings.

---

## 2. Relevant Existing Files and Their Responsibilities

| File | Responsibility |
| :--- | :--- |
| [`src/reader/ReaderPage.tsx`](file:///d:/Reader%20Experience/src/reader/ReaderPage.tsx) | Route container; loads PDF & IndexedDB state; manages toolbar, popovers, scrubber, keyboard shortcuts, `flat` mode rendering, and `MengToBookRenderer` props. |
| [`src/reader/MengToBookRenderer.tsx`](file:///d:/Reader%20Experience/src/reader/MengToBookRenderer.tsx) | React wrapper around `<iframe>` (`livre-book-renderer.html`); instantiates `SpreadRendererService` and translates React props/callbacks to `postMessage`. |
| [`src/reader/spreadRenderer.ts`](file:///d:/Reader%20Experience/src/reader/spreadRenderer.ts) | `SpreadRendererService`: maps spreads to page numbers, renders 1 or 2 PDF pages onto a `1760×1240` canvas, applies `'faithful'` or `'printed'` paper treatment (`#F5EEDF` laid paper + `analyzePageContent` + `cleanScannerBackground`), exports JPEG Data URL, builds & sanitizes `TextLayer` HTML. |
| [`public/landing-pages/livre-book-renderer.html`](file:///d:/Reader%20Experience/public/landing-pages/livre-book-renderer.html) | Standalone HTML/CSS/JS inside the reader `<iframe>`. Implements the 18-strip (`N=18`, `SPAN=0.449`, `BETA=0.60`) CSS 3D page curl, spring/tween loop, pointer drag, tilt, Antique Brass Loupe (`2.3×`), and text layer host. |
| [`public/landing-pages/meng-to-sketchbook.html`](file:///d:/Reader%20Experience/public/landing-pages/meng-to-sketchbook.html) | Original Meng To Sketchbook reference implementation (standalone portfolio demo with hardcoded artwork, intro riffle, and plate index). |
| [`src/reader/ReadingSidebar.tsx`](file:///d:/Reader%20Experience/src/reader/ReadingSidebar.tsx) | Collapsible drawer with 3 tabs: threaded TOC tree (`TocTreeNode`), Bookmarks list, and Search results with progress bar. |
| [`src/reader/tocService.ts`](file:///d:/Reader%20Experience/src/reader/tocService.ts) | `extractTableOfContents(pdfDoc)` and `findActiveTocItem(items, currentPage)` for PDF outline resolution. |
| [`src/reader/searchService.ts`](file:///d:/Reader%20Experience/src/reader/searchService.ts) | `DocumentSearchService`: extracts/caches per-page text, runs cancellable case-insensitive search with context snippets, detects image-only PDFs. |
| [`src/pdf/pdfWorkerInit.ts`](file:///d:/Reader%20Experience/src/pdf/pdfWorkerInit.ts) | Idempotent `initPdfWorker()` configuring `pdfjsLib.GlobalWorkerOptions.workerSrc`. |
| [`src/persistence/indexedDB.ts`](file:///d:/Reader%20Experience/src/persistence/indexedDB.ts) | IndexedDB (`livre-db` v2) CRUD for `books`, `progress` (`lastPage`, `timestamp`), and `bookmarks` (`by-bookId`, `by-bookId-page`). |
| [`src/persistence/types.ts`](file:///d:/Reader%20Experience/src/persistence/types.ts) | TypeScript interfaces: `LivreBook`, `BookProgress`, `BookBookmark`. |
| [`src/upload/pdfSecurity.ts`](file:///d:/Reader%20Experience/src/upload/pdfSecurity.ts) | `validatePdfFile`, `sanitizeMetadataString`, and `sanitizeTextLayerHtml` (strips `<script>`, `<iframe>`, `<object>`, `<embed>`, and `on*` handlers). |
| [`src/styles/reader.css`](file:///d:/Reader%20Experience/src/styles/reader.css) | Reader toolbar, sidebar, popovers, bottom scrubber, flat viewport, and responsive breakpoints (`1024px`, `768px`, `480px`, `360px`). |
| [`src/styles/tokens.css`](file:///d:/Reader%20Experience/src/styles/tokens.css) | Semantic design tokens (Bohemian palette, typography scale, spacing, radii, shadows, motion curves, z-index scale). |
| [`tests/spreadRenderer.test.ts`](file:///d:/Reader%20Experience/tests/spreadRenderer.test.ts) | Unit tests for `SpreadRendererService` spread math, odd/single pages, mobile mode, clamping, and paper modes. |
| [`tests/readerLayoutAndLoupe.test.ts`](file:///d:/Reader%20Experience/tests/readerLayoutAndLoupe.test.ts) | Unit tests for stage sizing (`1760/1240`) and loupe boundary clamping across 11 viewports. |

---

## 3. Current PDF Rendering Pipeline

1. **Initialization:** `ReaderPage` calls `initPdfWorker()` once at module load, reads `book.fileBlob.arrayBuffer()`, and calls `pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer), isEvalSupported: false })`.
2. **Book Mode (`SpreadRendererService`):**
   - Computes `{ left, right }` page numbers for `spreadIndex`.
   - Creates a `1760×1240` offscreen `<canvas>`.
   - Fills either `#FFFFFF` (`faithful`) or `#F5EEDF` with procedural laid-paper grain + radial illumination (`printed`).
   - Calls `renderPageToSpread()` per page: fetches `pdfDoc.getPage(pageNum)`, computes `fitScale` inside half-spread (`827×1165` desktop) or full-spread (`1654×1165` mobile), renders PDF at `fitScale * min(dpr, 1.5)` onto a temporary `<canvas>`, runs `analyzePageContent()` / `cleanScannerBackground()` if `printed`, composites onto the spread canvas, and zeroes the temporary canvas.
   - Draws central spine gradient and dashed binding stitch line.
   - Calls `canvas.toDataURL('image/jpeg', 0.88)`, zeroes the spread canvas, and renders `pdfjsLib.TextLayer` into a detached `div`, sanitizing `innerHTML` with `sanitizeTextLayerHtml()`.
   - Sends `{ spreadUrl, textLeftHtml, textRightHtml }` to the iframe via `postMessage`.
3. **Flat Mode (`ReaderPage.renderFlatPage`):**
   - Renders single page at `zoom` scale directly onto a `<canvas>` (cached in `PageCache`, max 5 pages) and mounts `pdfjsLib.TextLayer` directly in `.page-container`.

---

## 4. Current Caching Strategy

- **Book mode (`SpreadRendererService`):**
  - LRU `Map<number, RenderedSpread>` with `maxCacheSize = 8`.
  - `pendingRenders` map deduplicates concurrent requests for the same spread.
  - `activeRenderTasks` tracks `pdfjsLib.RenderTask` by `pageNum` for cancellation on `clear()`.
  - `prefetchSpreads(centerIndex, 2)` eagerly renders `±2` spreads around the active spread.
  - Eviction notifies the iframe via `LIVRE_EVICT_SPREAD` so `SPREADS[spreadIndex]` is deleted.
- **Flat mode (`PageCache`):**
  - LRU `Map<number, HTMLCanvasElement>` with `maxPages = 5`, zeroing evicted canvas dimensions (`width = 0; height = 0`).
- **Gaps in current caching:**
  - Caching is **spread-level** and **JPEG Data URL-based**. Changing layout mode, zoom resolution, or switching between `book` and `flat` modes cannot reuse already-rendered individual pages.
  - `MengToBookRenderer.tsx` includes `currentPage` in the dependency array of the `SpreadRendererService` initialization `useEffect` (line 101), causing `service.destroy()` and full cache wipe on **every single page turn**.

---

## 5. Existing Reader Features That Must Be Preserved

1. **PDF.js rendering & worker setup** (`isEvalSupported: false`, `initPdfWorker`).
2. **Paper & Ink Treatments:** `'faithful'` (pure white, original colors) and `'printed'` (warm `#F5EEDF` laid paper texture, `multiply` ink compositing, `analyzePageContent` dark/photo fallback, `cleanScannerBackground` for scanned PDFs), persisted in `localStorage` (`livre_paper_mode`).
3. **Dual Reading Modes:** `3D Physical Book` (`book`) and `Flat Continuous` (`flat`).
4. **Antique Brass Loupe (`2.3×`):** Draggable across the stage, toggleable via toolbar/appearance popover, auto-clamped on resize.
5. **Interactive Text Selection:** `pdfjsLib.TextLayer` positioned accurately over stationary pages.
6. **Reading Sidebar:** Threaded Table of Contents (`tocService.ts`), Bookmarks (`indexedDB.ts`), and Full-Document Search (`searchService.ts`) with progress and match jumping.
7. **Reading Progress & Resume:** Debounced `lastPage` persistence in IndexedDB (`livre-db` v2).
8. **Navigation & Controls:** Prev/Next buttons, page jump input, throttled progress scrubber, zoom controls (`60%–250%`), fullscreen toggle, keyboard shortcuts (`ArrowLeft`, `ArrowRight`, `PageUp`, `PageDown`, `Ctrl+F`, `Ctrl+B`, `Esc`).

---

## 6. Evaluation of Meng To Sketchbook Reference & Integration Points

### Reference Implementation (`meng-to-sketchbook.html`) Analysis
- **Reusable Mathematical & Interaction Concepts:**
  - **18-Strip Curved Surface (`N=18`, `SPAN=0.449`, `BETA=0.60`):** Nested `.strip` chain with `transform-style: preserve-3d`, `backface-visibility: hidden`, base angle $\theta = \pi t$, curl arc $\beta = \text{BETA} \cdot \sin(\pi t)$, root angle `tt = θ + β`, per-strip bend `td = 2β / N`, and Lambertian-like shading (`cos(tt - i*td)` driving `--lit`, `--a1`, `--a2`, plus `--shade = sin(πt)`).
  - **Physics Loop:** Clamped `dt <= 0.032` in `requestAnimationFrame`, damped harmonic spring (`k=170, c=26` for commit; `k=150, c=24` for cancel), and `viewSpring` smoothing for subtle 3D tilt (`TILT_X=4.5°`, `TILT_Y=7°`).
  - **Pointer Gesture Model:** `setPointerCapture`, horizontal drag normalized to `bookWidth * 0.62`, velocity tracking (`vel`), commit threshold (`t > 0.42 || vel > 1.1`), tap detection (`moved < 6px`).
  - **Visual Polish:** Layered `.sb-cast` ambient/contact/hair/corner shadows, `.sb-gutter-shadow` + `.sb-spine-crease`, `.loupe` brass/walnut styling with `radial-gradient` `mask-image` on `.zoomwrap`.
- **Demo-Specific Artifacts to Exclude:**
  - Hardcoded `PAGES` array and `meng-to-sketchbook/*.png` assets, `__threeuiStorageImage`, intro riffle (`startIntro`), `#plateList` index, and hero scroll button.

### Integration Strategy (Replacing the Iframe Bridge)
Moving the book presentation from `livre-book-renderer.html` (`<iframe>` + `postMessage`) into native React components + TypeScript engine modules under `src/reader/`:
- Eliminates JPEG Data URL encoding/decoding (`toDataURL` + `Image` decode) and `postMessage` payload serialization on every turn.
- Allows `PageSurface` to render `<canvas>` / `ImageBitmap` textures directly and host `pdfjsLib.TextLayer` natively in React without `innerHTML` string serialization.
- Enables true **adaptive mobile/tablet layout** (portrait single-page aspect ratio matching the PDF page instead of forcing a `1760×1240` two-page landscape box onto mobile screens).

---

## 7. Technical Risks and Recommended Solutions

| Risk | Root Cause in Current Code / Architecture | Recommended Solution |
| :--- | :--- | :--- |
| **1. `SpreadRendererService` destroyed on every turn** | `MengToBookRenderer.tsx` line 101 includes `currentPage` in the `useEffect` dependency array that constructs and destroys `SpreadRendererService`. | Remove `currentPage` from service lifecycle `useEffect`; use a ref for initial page and separate navigation sync effect. |
| **2. Single-page stepping in 2-page desktop mode** | `ReaderPage.tsx` `goPrev`/`goNext` always increments/decrements `currentPage` by `1`, even when desktop displays 2 pages per spread. | Route `goPrev`/`goNext` through `BookLayoutEngine` so desktop advances by spread (2 pages) while mobile advances by 1 page. |
| **3. Spread-level JPEG Data URL caching** | `SpreadRendererService` caches `1760×1240` JPEG strings instead of individual page textures; zoom/resize/mode switches discard all work. | Separate `PDFPageRenderer` and `PageTextureCache` keyed by `(pageNum, scaleBucket, paperMode)`, storing `HTMLCanvasElement` or `ImageBitmap` textures. |
| **4. Text layer synchronization & CSS breaks** | `livre-book-renderer.html` receives raw HTML strings via `postMessage`, losing PDF.js `--scale-factor` precision and requiring `innerHTML` injection. | Render `pdfjsLib.TextLayer` directly inside `PageSurface` aligned to the exact page box, disabling `pointer-events` and fading opacity during active curl/drag. |
| **5. Canvas memory growth on large PDFs** | High-DPR canvases (`1760×1240` or zoomed) accumulate GPU/RAM if not explicitly released. | Enforce bounded LRU `PageTextureCache` (e.g., max 14 pages, ~2–3 spreads ahead/behind), cap DPR at `2`, and zero `canvas.width = 0; canvas.height = 0` on eviction. |
| **6. Interruptible page turns** | Rapid key presses or pointer grabs mid-spring can leave `turn` or `SPREADS` out of sync. | `AnimationController` owns a single state machine (`idle | dragging | settling`); starting a new turn or drag cleanly cancels/settles the prior animation frame without orphaned timers. |
| **7. Duplicate & leaking event listeners** | `ReaderPage.tsx` line 556 has `keydown` `useEffect` with **no dependency array** (re-binds every render), AND `livre-book-renderer.html` binds a second `ArrowLeft`/`ArrowRight` listener. | Unify keyboard handling in `ReaderPage` (with proper deps) and scope pointer listeners in `PageGestureController` using React refs / cleanup returns. |
| **8. Mobile aspect ratio distortion** | `livre-book-renderer.html` locks `.sb-3d` to `aspect-ratio: 1760 / 1240` even when `isMobile` is true, wasting vertical screen space on portrait phones. | Introduce `MobileBook` presentation sized to the actual single-page portrait ratio (`pageWidth / pageHeight`), with swipe/slide or single-leaf curl. |
| **9. Progress compatibility** | Progress in IndexedDB (`BookProgress.lastPage`) must work seamlessly across desktop (2-page) and mobile (1-page) resizes. | Continue persisting 1-based `lastPage` (`number`) in IndexedDB; `BookLayoutEngine` deterministically maps `lastPage <-> spreadIndex` for any layout mode. |

---

## 8. Proposed Component & Engine Architecture Evaluation

Evaluating the proposed structure against the actual Livre codebase:

```text
BookPresentation (src/reader/presentation/)
├── DesktopBook.tsx       # Two-page spread stage, 3D tilt, layered shadows, 18-strip curl host
├── MobileBook.tsx        # Adaptive single-page stage for <768px (portrait ratio, touch swipe)
├── BookSpine.tsx         # Central crevice, gutter shadow, and subtle page-rise highlights
├── PageSurface.tsx       # Renders cached page canvas/bitmap + aligned PDF.js TextLayer
└── BookToolbar           # REUSE existing toolbar & bottom bar in ReaderPage.tsx (avoid duplication)

BookEngine (src/reader/engine/)
├── PDFPageRenderer.ts    # Wraps pdfDoc.getPage(), RenderTask cancellation, faithful/printed treatment
├── PageTextureCache.ts   # Bounded LRU cache for rendered page textures (canvas + textContent)
├── BookLayoutEngine.ts   # Pure spread/page mapping, viewport fitting (desktop 2-up vs mobile 1-up)
├── CurlGeometry.ts       # Pure math for N=18 strips: theta, beta, tt, td, lighting (lit, a1, a2)
├── PageCurlEngine.ts     # Manages active curl strip DOM/CSS vars & front/back texture bindings
├── AnimationController.ts# rAF loop, clamped dt, damped spring + tween, view tilt interpolation
├── PageGestureController.ts # Pointer capture, drag velocity, tap vs drag, swipe threshold
└── MagnifierRenderer.ts  # Antique Brass Loupe lens rendering, stage clamping, shove & ease
```

### Adaptation Decisions
- **Reuse `ReaderPage` toolbar & `ReadingSidebar`:** Rather than creating a redundant `BookToolbar` component that duplicates `ReaderPage.tsx` lines 581–963 and breaks `reader.css` selectors, keep the toolbar/bottom-bar in `ReaderPage.tsx` (or extract a thin `ReaderToolbar.tsx` later only if needed) and fix its `keydown` dependency array and spread-aware `goPrev`/`goNext`.
- **Merge `PageCurlEngine` + `CurlGeometry` cleanly:** `CurlGeometry.ts` should remain pure, DOM-free TypeScript so it is 100% unit-testable in Node (`npx tsx --test`).
- **Keep `SpreadRendererService` or deprecate gracefully:** During migration, `tests/spreadRenderer.test.ts` can remain green while `BookLayoutEngine` and `PDFPageRenderer` take over; `livre-book-renderer.html` should remain untouched until the new `BookPresentation` is verified.

---

## 9. Proposed Page and Spread Data Models

```typescript
export type ReadingLayoutMode = 'desktop-spread' | 'mobile-single';
export type PaperAppearanceMode = 'faithful' | 'printed';

export interface PageDimensions {
  width: number;
  height: number;
  aspectRatio: number;
}

export interface RenderedPageTexture {
  pageNum: number;
  scale: number;
  paperMode: PaperAppearanceMode;
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  textContent: any | null; // PDF.js TextContent for TextLayer
  lastUsedAt: number;
}

export interface BookSpread {
  spreadIndex: number;
  mode: ReadingLayoutMode;
  leftPage: number | null;  // 1-based page number, or null if blank
  rightPage: number | null; // 1-based page number, or null if single-page / odd-end
}

export interface CurlFrameState {
  dir: 'next' | 'prev';
  fromSpread: number;
  toSpread: number;
  t: number; // 0..1 progress
  thetaDeg: number;
  deltaDeg: number;
  shade: number;
  strips: Array<{ lit: number; a1: number; a2: number }>;
}
```

---

## 10. Testing Strategy

1. **Pure Engine Unit Tests (`npx tsx --test tests/*.test.ts`):**
   - `BookLayoutEngine`: spread calculation for even/odd/single-page PDFs, `page <-> spread` round-tripping, desktop vs mobile switching, viewport fit math.
   - `CurlGeometry`: boundary conditions at `t=0`, `t=0.5`, `t=1`, monotonicity, symmetry between `next` and `prev`, lighting bounds `[0, 1]`.
   - `AnimationController`: spring convergence, `dt` clamping, mid-turn interruption/cancellation.
   - `PageTextureCache`: LRU eviction, `canvas.width = 0` memory release, cache key invalidation on `scale` or `paperMode` change.
2. **Existing Regression Suite:**
   - All 30 existing tests (`persistenceLogic`, `readerLayoutAndLoupe`, `readingSidebar`, `searchService`, `spreadRenderer`, `tocService`, `uploadValidation`) must continue passing.
3. **Static & Build Checks:**
   - `npx tsc --noEmit` (strict TypeScript) and `npm run build` (Vite production chunking).
4. **Browser E2E & Visual Verification (CDP):**
   - Verify desktop (`1440×900`, `1280×800`), tablet (`768×1024`), and mobile (`390×844`, `360×800`) viewports: two-page spread + central spine on desktop, 18-strip curl animation, text selection, Brass Loupe, TOC/Bookmarks/Search navigation, and zero console errors or canvas leaks.

---

## 11. Files That Should Be Modified (In Subsequent Phases)

- [`src/reader/ReaderPage.tsx`](file:///d:/Reader%20Experience/src/reader/ReaderPage.tsx) — Fix `keydown` hook deps, wire spread-aware `goPrev`/`goNext`, mount `BookPresentation` in place of `MengToBookRenderer` iframe.
- [`src/styles/reader.css`](file:///d:/Reader%20Experience/src/styles/reader.css) — Add styles for in-process `DesktopBook`, `MobileBook`, `BookSpine`, `PageSurface`, 18-strip curl layers, and `MagnifierRenderer`.
- New modules under `src/reader/engine/` and `src/reader/presentation/`.
- New unit test files under `tests/`.

---

## 12. Files That Should Remain Untouched

- [`src/upload/*`](file:///d:/Reader%20Experience/src/upload/UploadLandingPage.tsx) & [`src/styles/upload.css`](file:///d:/Reader%20Experience/src/styles/upload.css) — Landing page, upload validation, security, and processing flow.
- [`src/library/*`](file:///d:/Reader%20Experience/src/library/LibraryPage.tsx) — Library grid, cards, and metadata editing.
- [`src/persistence/indexedDB.ts`](file:///d:/Reader%20Experience/src/persistence/indexedDB.ts) & [`src/persistence/types.ts`](file:///d:/Reader%20Experience/src/persistence/types.ts) — IndexedDB `livre-db` v2 schema compatibility.
- [`src/reader/tocService.ts`](file:///d:/Reader%20Experience/src/reader/tocService.ts), [`src/reader/searchService.ts`](file:///d:/Reader%20Experience/src/reader/searchService.ts), [`src/reader/ReadingSidebar.tsx`](file:///d:/Reader%20Experience/src/reader/ReadingSidebar.tsx) — Outline, search, and sidebar UI.
- [`src/pdf/pdfWorkerInit.ts`](file:///d:/Reader%20Experience/src/pdf/pdfWorkerInit.ts) & [`src/upload/pdfSecurity.ts`](file:///d:/Reader%20Experience/src/upload/pdfSecurity.ts) — Worker init and security sanitizers.
- [`public/landing-pages/meng-to-sketchbook.html`](file:///d:/Reader%20Experience/public/landing-pages/meng-to-sketchbook.html) — Reference file.
- [`src/styles/tokens.css`](file:///d:/Reader%20Experience/src/styles/tokens.css), [`src/styles/typography.css`](file:///d:/Reader%20Experience/src/styles/typography.css), [`src/styles/responsive.css`](file:///d:/Reader%20Experience/src/styles/responsive.css), [`src/styles/motion.css`](file:///d:/Reader%20Experience/src/styles/motion.css).
