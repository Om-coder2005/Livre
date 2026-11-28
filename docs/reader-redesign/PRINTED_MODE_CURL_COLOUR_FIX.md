# TARGETED FIX — YELLOW OVERLAY DURING PRINTED-ON-PAPER PAGE TURNS

**Date:** 2026-11-28  
**Scope:** Investigation and fix for yellow/shadow appearance specifically in `Printed on Paper` mode during page turns and on the opening blank page.

---

## 1. Investigation Findings

### A. `PDFPageRenderer.ts`
- Verified that `drawWarmPaperGround()` (`#F5EEDF` + laid paper grain) and `globalCompositeOperation = 'multiply'` are applied **exactly once** per page texture when `paperMode === 'printed'` and stored in `PageTextureCache` under `${pageNum}:${pixelWidth}:printed`.
- Subsequent cache hits (`getCached` / `renderPage`) return the already-processed `HTMLCanvasElement` without re-applying `#F5EEDF` or `multiply`.

### B. `PageCurlOverlay.tsx` & `PageCurlEngine.ts`
- `PageCurlOverlay` slices `cached.canvas` once per turn via `ctx.drawImage()` (`stripPixel = [246, 239, 225, 255]`, matching `#F5EEDF` paper ground).
- Neither `PageCurlOverlay` nor `PageCurlEngine` adds an extra `#F5EEDF` layer or `multiply` blend over the turning sheet.

### C. `CurlGeometry.ts` & `reader.css`
- **Root Cause 1 (Warm Sepia + Ivory Multiplication):** In `Printed on Paper` mode, the base page is already warm ivory (`#F5EEDF`, `rgb(245, 238, 223)`, `R - B = +22`). Previously, `.native-face .sh` blended `rgba(58, 43, 20, 0.52)` (`R - B = +38`) over `#F5EEDF`, pushing the darkened mid-turn surface to `rgb(148, 137, 117)` (`R - B = +31`, `R/B = 1.26`), creating a muddy yellowish-ochre cast. Updating `.native-desktop-book.is-printed` `.sh` to `rgba(44, 38, 32, var(--a1/a2))` and `.gl` to `#FFFDF9` keeps the shading warm-neutral without yellowing.
- **Root Cause 2 (Transparent Blank Page Ground):** Visual inspection of `printed_stationary.png` revealed that `.native-page-surface.is-blank.paper-printed` used `radial-gradient(..., rgba(255, 252, 245, 0.25) 0%, rgba(245, 238, 223, 0.95) 75%, #EFE6D4 100%)` with **no opaque fallback background**, allowing `.native-book-shadow-ambient` / `.native-book-shadow-contact` (`z-index: 0`) to bleed through the blank opening/trailing page. Added opaque `#F5EEDF` base under the radial gradient in [`src/styles/reader.css`](file:///d:/Reader%20Experience/src/styles/reader.css).

---

## 2. Files Modified / Added

- [`src/styles/reader.css`](file:///d:/Reader%20Experience/src/styles/reader.css) (modified — opaque `#F5EEDF` base on `.native-page-surface.is-blank.paper-printed`, warm-neutral `rgba(44, 38, 32, ...)` curl shading and `#FFFDF9` highlights for `.is-printed`)
- [`tests/printedModeCurlColour.test.ts`](file:///d:/Reader%20Experience/tests/printedModeCurlColour.test.ts) (created — verifies `printed` paper treatment is applied exactly once and cached without double-application)

---

## 3. Regression & Verification Results

- **`npx tsc --noEmit`:** **0 errors**
- **`npm test` (`npx tsx --test tests/*.test.ts`):** **62 / 62 passing** (`1487.91ms`)
- **`npm run build` (`vite build`):** **Succeeded** (`76 modules transformed` in `2.60s`)
- **Headless Chrome CDP (`clean-white-printed-5p.pdf`):**
  - Captured and visually inspected `printed_stationary.png`, `printed_forward_mid.png`, `printed_completed.png`, and `printed_reverse_mid.png`.
  - Turning strip pixel RGB: `[246, 239, 225, 255]` (matches `#F5EEDF` stationary paper, confirming paper grain is applied once).
