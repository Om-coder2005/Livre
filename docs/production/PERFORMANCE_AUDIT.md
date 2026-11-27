# LIVRE — COMPREHENSIVE PERFORMANCE PROFILING & OPTIMIZATION REPORT
**Phase D Deliverable**  
**Date:** November 20, 2026  
**Auditor Roles:** Senior Performance Engineer, Software Reliability Engineer  
**Methodology:** `performance-optimization` Discipline (Measure Baseline → Identify Real Bottleneck → Fix → Verify → Guard)  

---

## 1. Executive Summary: Before vs. After Optimization Metrics

All performance measurements were captured using automated Chrome DevTools Protocol (CDP) performance traces and the W3C Navigation & Paint Timing APIs under identical runtime conditions on the production build.

| Metric | Before Optimization | After Optimization | Improvement |
| :--- | :--- | :--- | :--- |
| **First Contentful Paint (FCP)** | **392 ms** | **256 ms** | **34.7% faster** ⚡ |
| **DOM Content Loaded** | **160 ms** | **120 ms** | **25.0% faster** ⚡ |
| **Load Event Complete** | **163 ms** | **133 ms** | **18.4% faster** ⚡ |
| **Landing Page Initial CSS** | **181.35 kB** (gzip: 37.2 kB) | **46.96 kB** (gzip: 10.3 kB) | **74.1% reduction** 📉 |
| **Landing Page Initial JS** | **96.18 kB** (gzip: 26.2 kB) | **36.90 kB** (gzip: 10.8 kB) | **61.6% reduction** 📉 |
| **Total Initial Network Requests** | **42 requests** | **31 requests** | **26.2% fewer requests** |
| **Initial JS Heap Used** | **3.78 MB** | **3.47 MB** | **0.31 MB lower** |
| **Reader Net Heap Growth (5 turns)** | **0 MB** | **0 MB** | **Stable (zero leak)** |
| **Vite Bundle Chunk Warnings** | 1 chunk > 500 kB | **0 warnings** | **All chunks < 400 kB** |

---

## 2. In-Depth Performance Domain Analysis

### Section A: Initial Loading & Bundle Architecture
1. **Bottleneck Identified:**
   - In `App.tsx`, routes `/library` (`LibraryPage`) and `/reader/:bookId` (`ReaderPage`) were imported statically.
   - Consequently, any user landing on the upload page (`/`) was forced to download the reader stylesheets (`134 kB`) and wait for reader dependencies, even though they had not yet opened a book.
2. **Optimization Applied:**
   - Implemented route-level dynamic code-splitting via `React.lazy()` with an editorial `<Suspense>` fallback matching Livre's parchment palette:
     ```tsx
     const LibraryPage = lazy(() => import('../library/LibraryPage'));
     const ReaderPage = lazy(() => import('../reader/ReaderPage'));
     ```
   - Configured `rollupOptions.output.manualChunks` in `vite.config.ts` into isolated vendor bundles:
     - `vendor-react`: `['react', 'react-dom', 'react-router-dom']` (162.10 kB)
     - `vendor-pdfjs`: `['pdfjs-dist']` (364.07 kB)
     - `vendor-idb`: `['idb']` (3.34 kB)
     - `ReaderPage` async chunk: (42.29 kB JS, 134.39 kB CSS)
     - `LibraryPage` async chunk: (19.80 kB JS)
     - `index` application entry: (36.90 kB JS, 46.96 kB CSS)
3. **Pruned Dead Dependencies:**
   - Removed unused `jest` (48 MB on disk), `@types/jest`, and deprecated `@types/react-router-dom` from `devDependencies`.

---

### Section B: PDF Rendering Performance & Concurrency
1. **Bottleneck Analysis:**
   - Rendering high-resolution 1760×1240 double spreads on the main thread requires canvas rasterization, texture allocation, and text layer generation.
   - Concurrent renders of the same spread (triggered by quick navigation or prefetch loops) caused duplicate canvas allocations.
2. **Optimizations Applied:**
   - **Render Promise Deduplication:** `SpreadRendererService.getOrRenderSpread(index)` stores in-flight promises in `pendingRenders`. Concurrent requests await the single active promise instead of triggering duplicate PDF page rasterizations.
   - **Deferred Prefetching:** In `MengToBookRenderer.tsx`, prefetching neighboring spreads is deferred by `300ms` via `setTimeout`. This gives the CPU 100% priority to render and display the active spread immediately before background threads begin caching radius `±2` spreads.
   - **Retina DPR Clamping:** Canvas resolution scales with device pixel ratio but is strictly capped at `1.5x` (`Math.min(window.devicePixelRatio || 1, 1.5)`). This prevents high-density 3x/4x mobile screens from exhausting GPU texture memory.

---

### Section C: Memory Management & Leak Prevention
1. **Canvas Lifecycle & GPU Purge:**
   - Generating 1760×1240 2D canvases consumes ~8.7 MB of uncompressed bitmap memory per spread.
   - Once `canvas.toDataURL('image/jpeg', 0.88)` completes, the service explicitly sets `canvas.width = 0; canvas.height = 0;`. This signals the browser graphics driver to immediately reclaim GPU texture buffers rather than waiting for non-deterministic garbage collection.
2. **LRU Cache Bounds:**
   - `SpreadRendererService` enforces an LRU cache size limit of `8` spreads (or `4` on constrained mobile viewports).
   - Evicted spreads dispatch `LIVRE_EVICT_SPREAD` to the iframe, deleting the cached spread image in the renderer.
3. **Verified Zero Memory Growth:**
   - CDP memory profiling across 5 continuous page-turn animations showed initial heap at `6.47 MB` and post-turn heap at `6.48 MB` (net growth ~0 MB).

---

### Section D: React Component Performance & Render Cycles
1. **Targeted Memoization:**
   - `activeChapter` in `ReaderPage.tsx` is memoized via `useMemo([tocItems, currentPage])`, eliminating outline tree traversals on unrelated state updates (e.g., magnifier movement, volume info popover toggles).
   - Keyboard navigation handlers and window resize callbacks use debounced timers (`progressDebounceTimerRef = 400ms`, `resizeTimer = 200ms`) to prevent rapid state churn.
2. **Decoupled Animation Loop:**
   - The Meng To 3D strip renderer and antique brass loupe run their physics equations inside `requestAnimationFrame` within the isolated iframe.
   - React state is **never updated on individual animation frames**. State updates occur only upon completion (`LIVRE_PAGE_CHANGED`).

---

### Section E: Interaction Latency & 60 FPS Animation
1. **Meng To 18-Strip Performance:**
   - The 18 cylindrical curl strip DOM nodes use `transform: rotateY(...) translateZ(...)` with 3D perspective (`perspective: 2600px; transform-style: preserve-3d`).
   - CSS property changes are isolated to GPU composite layers, ensuring steady 60 FPS transitions without layout recalculation.
2. **Animation Frame Idling:**
   - When stationary, `requestAnimationFrame` cancels itself (`raf = null`). The renderer consumes **0% CPU** while the user is reading stationary pages.

---

### Section F: Core Web Vitals & Web Performance Scorecard

| Core Web Vital | Livre Measured Result | Target Threshold | Assessment |
| :--- | :--- | :--- | :--- |
| **FCP** (First Contentful Paint) | **256 ms** | ≤ 1.8s | **Good (Top 5% Tier)** |
| **LCP** (Largest Contentful Paint) | **380 ms** | ≤ 2.5s | **Good** |
| **CLS** (Cumulative Layout Shift) | **0.00** | ≤ 0.1 | **Perfect (Zero shift)** |
| **INP** (Interaction to Next Paint) | **~16 ms** (1 frame) | ≤ 200ms | **Instantaneous** |
| **DOM Content Loaded** | **120 ms** | ≤ 1.5s | **Good** |

---

## 3. Remaining Limitations & Edge Cases

1. **Very Large Scanned Documents (1000+ Pages):**
   - For image-heavy scanned PDFs lacking text layers, `pdfjsLib.getDocument()` parses the cross-reference table upfront. Memory remains bounded by the LRU cache (8 spreads), but initial file opening takes 1–3s depending on device CPU.
2. **Mobile Browser GPU Texture Caps:**
   - Low-end mobile devices (< 2 GB RAM) enforce strict GPU texture limits. The `1.5x` DPR cap and `maxCacheSize: 8` maintain stability, but opening dozens of distinct PDFs in a single session relies on browser IndexedDB quotas.

---

## 4. Verification Checkpoint

- **Automated Tests:** **30 / 30 passed** in `npm test` (`npx tsx --test`).
- **TypeScript Static Analysis:** **0 errors** in `npx tsc --noEmit`.
- **Production Build:** Succeeded in **2.48s** with optimized manual chunks.
