# PRE-PHASE 1 — ARCHITECTURAL CORRECTIONS & NAVIGATION DESIGN

**Date:** 2026-11-27  
**Status:** Pre-Phase 1 corrections applied; ready for Phase 1 approval.

---

## 1. Renderer Lifecycle Fix (`MengToBookRenderer.tsx`)

### Root Cause
In [`src/reader/MengToBookRenderer.tsx`](file:///d:/Reader%20Experience/src/reader/MengToBookRenderer.tsx), the `useEffect` responsible for creating `SpreadRendererService` and registering the `resize` listener included `currentPage` and `paperMode` in its dependency array. Consequently, every single page turn triggered `service.destroy()`, wiping the 8-spread LRU cache and cancelling in-flight prefetch tasks. Additionally, the `message` listener `useEffect` included `currentPage` and `onPageChange`, causing listener teardown/re-registration on every turn.

### Fix Applied
- Added `currentPageRef`, `paperModeRef`, `onPageChangeRef`, and `onNavigateDirectionRef` so callbacks and resize/ready handlers always read the latest values without re-running initialization effects.
- Scoped the `SpreadRendererService` lifecycle `useEffect` strictly to `[pdfDoc, handleSpreadEvicted, postToIframe, sendSpreadToIframe]`.
- Scoped the `message` listener `useEffect` to `[pdfDoc.numPages, postToIframe, sendSpreadToIframe]`.

---

## 2. Keyboard Navigation Ownership (`ReaderPage.tsx` & `livre-book-renderer.html`)

### Root Cause
1. [`src/reader/ReaderPage.tsx`](file:///d:/Reader%20Experience/src/reader/ReaderPage.tsx) registered `window.addEventListener('keydown', ...)` inside a `useEffect` with **no dependency array**, re-attaching the listener on every render.
2. [`public/landing-pages/livre-book-renderer.html`](file:///d:/Reader%20Experience/public/landing-pages/livre-book-renderer.html) registered a second `keydown` listener that independently called `step('next' | 'prev')`, creating divergent navigation behavior depending on whether focus was in the parent document or the iframe.

### Fix Applied
- **Single Owner (`ReaderPage.tsx`):** `ReaderPage` is now the sole owner of keyboard navigation. `goPrev` and `goNext` are memoized with `useCallback`, `handleToggleBookmarkCurrentPage` is accessed via `toggleBookmarkRef`, and the `keydown` `useEffect` uses an explicit dependency array `[goPrev, goNext, appearanceOpen, settingsOpen, sidebarOpen]`.
- **Input Safety:** Navigation keys (`ArrowLeft`, `ArrowRight`, `PageUp`, `PageDown`) ignore events when modifier keys are held or when `target` is `INPUT`, `TEXTAREA`, `SELECT`, or `isContentEditable`.
- **Iframe Delegation:** `livre-book-renderer.html` no longer calls `step()` directly on `keydown`; instead it emits `{ type: 'LIVRE_KEYDOWN', dir }` to `ReaderPage` via `onNavigateDirection`.

---

## 3. Navigation Architecture Investigation (Task 3)

### Current State & Limitation
- `ReaderPage` tracks a single 1-based `currentPage` (`1..pageCount`) and persists `BookProgress.lastPage` in IndexedDB.
- In `ReaderPage`, `goPrev()` and `goNext()` currently perform `currentPage - 1` and `currentPage + 1`.
- In `SpreadRendererService` (desktop 2-page mode):
  - Spread `0` = pages `1–2`
  - Spread `1` = pages `3–4`
  - `getSpreadIndexForPage(page)` = `Math.floor((page - 1) / 2)`
- Because `goNext()` only increments `currentPage` by `1` (e.g., `1 -> 2`), `getSpreadIndexForPage(2)` still resolves to `0`, meaning a single `Next` click/keypress on an odd page does not advance to the next spread.

### Recommended Architecture for Phase 1 (`BookLayoutEngine`)
1. **Canonical State Remains 1-Based `currentPage`:**
   - `ReaderPage` and IndexedDB (`BookProgress.lastPage`) continue storing the 1-based individual page number (`1..pageCount`). This guarantees zero schema changes and seamless cross-device resume.
2. **Layout-Aware Stepping (`BookLayoutEngine`):**
   - **Desktop (`desktop-spread`, `>= 768px`):**
     - `spreadIndex = Math.floor((currentPage - 1) / 2)`
     - `goNext()` -> `Math.min(pageCount, (spreadIndex + 1) * 2 + 1)` (jumps to left page of next spread; disabled when `spreadIndex >= totalSpreads - 1`).
     - `goPrev()` -> `Math.max(1, (spreadIndex - 1) * 2 + 1)` (jumps to left page of previous spread; disabled when `spreadIndex <= 0`).
   - **Mobile / Tablet (`mobile-single`, `< 768px`) & `flat` mode:**
     - `goNext()` -> `Math.min(pageCount, currentPage + 1)`
     - `goPrev()` -> `Math.max(1, currentPage - 1)`
3. **Direct Page Jumps (TOC, Bookmarks, Search, Page Input, Scrubber):**
   - Directly set `currentPage = clamp(targetPage, 1, pageCount)`.
   - `BookLayoutEngine.getSpreadForPage(currentPage, layoutMode)` resolves the target spread automatically.
4. **First & Last Page Boundaries:**
   - First spread (`spreadIndex === 0`) disables Prev; last spread (`spreadIndex === totalSpreads - 1`) disables Next.
   - Odd `pageCount` on desktop renders `leftPage = pageCount`, `rightPage = null` (blank paper surface).
5. **Layout Changes Without Losing Position:**
   - Because `currentPage` is the single source of truth, resizing between desktop (`2-up`) and mobile (`1-up`) recomputes `spreadIndex` from `currentPage` without altering `currentPage` or losing reading position.
