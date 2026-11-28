# BUG FIX — `PDFPageRenderer` DESTROYED WHILE PAGES ARE STILL RENDERING

**Date:** 2026-11-28  
**Priority:** High  
**Status:** Resolved & verified in TypeScript, unit tests, production build, and Vite dev mode (`React.StrictMode`).

---

## 1. Root Cause

In [`src/main.tsx`](file:///d:/Reader%20Experience/src/main.tsx), the application is wrapped in `<React.StrictMode>`.  
In [`src/reader/presentation/BookPresentation.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/BookPresentation.tsx), `PDFPageRenderer` was previously created inside `useMemo(() => new PDFPageRenderer(pdfDoc), [pdfDoc])` and destroyed inside a `useEffect` cleanup (`() => renderer.destroy()`).

In React 18 Strict Mode:
- React intentionally runs `useEffect` setup → cleanup → setup on initial mount, **while preserving `useMemo` values across the simulated remount**.
- Consequently, `useEffect` cleanup destroyed the memoized `PDFPageRenderer` instance, and the simulated remount passed that **already-destroyed** instance down to `DesktopBook`, `MobileBook`, `PageSurface`, and `BrassLoupe`, causing every `renderPage()` call to throw `Error: PDFPageRenderer has been destroyed`.

---

## 2. Exact Sequence That Caused the Error

1. `BookPresentation` mounts for `pdfDoc` → `useMemo` allocates `Renderer #1`.
2. React Strict Mode simulates unmount → `useEffect` cleanup invokes `Renderer #1.destroy()`, setting `this.destroyed = true`.
3. React Strict Mode simulates remount → `useMemo` returns the **same `Renderer #1`** reference (now `destroyed === true`).
4. Child `PageSurface` components mount and invoke `renderer.renderPage({ pageNum: 1..5, ... })` on `Renderer #1`, throwing `Error: PDFPageRenderer has been destroyed`.
5. `PageSurface` caught the exception and displayed `"Unable to render page N."` alongside console warnings.

---

## 3. Lifecycle & Ownership Changes

1. **Single Owner (`BookPresentation.tsx`):**
   - Replaced `useMemo` + `useEffect` with `useState<PDFPageRenderer | null>(null)` + a paired `useEffect`:
     - Setup creates `const instance = new PDFPageRenderer(pdfDoc)` and calls `setRenderer(instance)`.
     - Cleanup calls `instance.destroy()` and clears `renderer` if it still points to `instance`.
   - Under React 18 Strict Mode, the simulated remount creates a fresh, live `Renderer #2`, while `Renderer #1` is never passed to mounted children after destruction.
   - `DesktopBook` / `MobileBook` only mount when `renderer !== null`.
2. **Idempotent Teardown & Explicit Error Classification (`PDFPageRenderer.ts`):**
   - Added `isDestroyed()` public getter, `RendererDestroyedError` class (`name = 'RendererDestroyedError'`), and `isCancellationOrTeardownError(err)` helper.
   - Made `destroy()` idempotent (`if (this.destroyed) return;`), incrementing `generation`, cancelling all active `RenderTask`s, and clearing `PageTextureCache` and `textContentCache`.
3. **Teardown-Safe Consumers (`PageSurface.tsx`, `PageCurlOverlay.tsx`, `BrassLoupe.tsx`):**
   - Guard `renderer.isDestroyed()` before starting renders and before mutating state/canvas after async awaits.
   - `PageSurface` suppresses `isCancellationOrTeardownError(err)` silently (no console warning, no inline error banner), while preserving inline `.native-page-error` feedback for genuine PDF rendering failures (e.g., `InvalidPDFException`).

---

## 4. Files Modified / Added

- [`src/reader/presentation/BookPresentation.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/BookPresentation.tsx) (modified)
- [`src/reader/engine/PDFPageRenderer.ts`](file:///d:/Reader%20Experience/src/reader/engine/PDFPageRenderer.ts) (modified)
- [`src/reader/presentation/PageSurface.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/PageSurface.tsx) (modified)
- [`src/reader/presentation/PageCurlOverlay.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/PageCurlOverlay.tsx) (modified)
- [`src/reader/presentation/BrassLoupe.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/BrassLoupe.tsx) (modified)
- [`tests/rendererLifecycle.test.ts`](file:///d:/Reader%20Experience/tests/rendererLifecycle.test.ts) (created)

---

## 5. Regression Tests Added

Added [`tests/rendererLifecycle.test.ts`](file:///d:/Reader%20Experience/tests/rendererLifecycle.test.ts):
- Destroying `PDFPageRenderer` while a page render is pending rejects with `isCancellationOrTeardownError`, zeroes cache, allows idempotent `destroy()`, rejects subsequent calls on the obsolete instance with `RendererDestroyedError`, and verifies a newly constructed `PDFPageRenderer` works cleanly.
- Verifies genuine PDF failures (`InvalidPDFException`) are **not** classified as teardown errors so UI error feedback remains visible.

---

## 6. Actual TypeScript, Test & Build Results

Executed after the final code edit:
- **`npx tsc --noEmit`:** **0 errors**
- **`npm test` (`npx tsx --test tests/*.test.ts`):** **61 / 61 passing** (`1513.09ms`)
- **`npm run build` (`vite build`):** **Succeeded** (`76 modules transformed` in `8.93s`)

---

## 7. Browser Verification Results

Verified in headless Chrome CDP against the **Vite development server (`127.0.0.1:5178`, `React.StrictMode` active)** with `public/sample-docs/botanical-field-studies.pdf`:
- Initial load, Next spread navigation, `Flat Continuous` ↔ `Adaptive Book` mode switching, `Printed on Paper` mode switch, and `390×844` mobile resize all completed with:
  - `.native-page-error` present: **`false`**
  - `PDFPageRenderer` console errors/warnings: **`0`**
  - Uncaught runtime exceptions: **`0`**
