# PHASE 2 — REALISTIC PHYSICAL PAGE-CURL ANIMATION ENGINE

**Date:** 2026-11-28  
**Status:** Implemented & verified. Awaiting approval before Phase 3.

---

## 1. Curl Geometry Architecture

Implemented in [`src/reader/engine/CurlGeometry.ts`](file:///d:/Reader%20Experience/src/reader/engine/CurlGeometry.ts) as a pure, DOM-independent TypeScript module:
- **18-Strip Nested Chain:** `DEFAULT_STRIP_COUNT = 18`, `DEFAULT_PEAK_CURL_RAD = 0.60`, `DEFAULT_MAX_SHADE_ALPHA = 0.62`.
- **Unified Bidirectional Math:** Supports both `'next'` (right-to-left) and `'prev'` (left-to-right) from a single calculation:
  - $\theta = \pi t$, $\beta = 0.60 \cdot \sin(\pi t)$ (flat at $t=0$ and $t=1$, curved mid-turn).
  - Root rotation $\text{tt} = \theta + \beta$ (`--tt`), per-strip bend $\text{td} = 2\beta / N$ (`--td`), overall turn shade $\sin(\pi t)$ (`--shade`).
  - Per-strip Lambertian lighting `lit = |cos(tt - i·td)|`, shadow opacities `a1`, `a2`, and `frontVisible` flag.

---

## 2. Animation Controller

Implemented in [`src/reader/engine/AnimationController.ts`](file:///d:/Reader%20Experience/src/reader/engine/AnimationController.ts):
- Single `requestAnimationFrame` loop with delta-time clamped to `0.032s` for frame-rate independence and tab-switch stability.
- Damped harmonic spring physics (`stiffness = 170, damping = 26` on commit; `150, 24` on cancel).
- Lifecycle states (`idle | dragging | settling`) tracked without React state updates per frame; per-frame transforms mutate CSS custom properties directly on DOM refs.
- Safe mid-flight interruption (`beginDrag()`, `animateTo()`, `cancel()`) and `prefers-reduced-motion` immediate snap.

---

## 3. Pointer Interaction

Implemented in [`src/reader/engine/PageGestureController.ts`](file:///d:/Reader%20Experience/src/reader/engine/PageGestureController.ts) and wired in [`DesktopBook.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/DesktopBook.tsx):
- Supports dragging from outer page edges/corners (`relX <= 0.18 || relX >= 0.82` or outer top/bottom margins) with `setPointerCapture`.
- Preserves native browser text selection in `.native-text-layer span` when clicking interior text.
- Tracks drag progress (`0..1`) and velocity (`progress / sec`):
  - Tap (`moved < 6px`) -> commits turn.
  - Drag release -> commits if `t > 0.42 || velocity > 1.1`; otherwise springs back to `0`.

---

## 4. Front / Back PDF Texture Mapping

Implemented in [`src/reader/engine/PageCurlEngine.ts`](file:///d:/Reader%20Experience/src/reader/engine/PageCurlEngine.ts) and [`src/reader/presentation/PageCurlOverlay.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/PageCurlOverlay.tsx):
- Uses `BookLayoutEngine` and cached `<canvas>` textures from `PDFPageRenderer` / `PageTextureCache`:
  - `[Blank, 1] -> [2, 3]`: `underLeft = null`, `front = 1`, `back = 2`, `underRight = 3`.
  - `[2, 3] -> [4, 5]`: `underLeft = 2`, `front = 3`, `back = 4`, `underRight = 5`.
  - Backward turns reverse the exact same sheet relationship.
- Blank opening/trailing pages render paper ground without creating fake PDF textures.
- Strip canvas slices are drawn once per turn via `ctx.drawImage()` and zeroed on cleanup.

---

## 5. Dynamic Lighting & Shadows

Implemented in [`src/styles/reader.css`](file:///d:/Reader%20Experience/src/styles/reader.css) and `PageCurlOverlay.tsx`:
- Ambient and contact book shadows scale softly with `calc(1 - var(--shade, 0) * ...)` as the leaf lifts.
- `.native-turn-gutter-shade` casts a subtle directional shadow onto the stationary half beneath the lifted sheet.
- Each strip face renders `.sh` (linear gradient between `--a1` and `--a2`) and `.gl` (subtle `#fffaf0` highlight scaled by `--shade * --lit² * 0.18`).
- Both `'faithful'` and `'printed'` paper modes are preserved.

---

## 6. Desktop Implementation

- `DesktopBook.tsx` hosts `PageCurlEngine`, `AnimationController`, and `PageGestureController` with `perspective: 2200px` and `transform-style: preserve-3d`.
- Disables `.native-text-layer` (`pointer-events: none; opacity: 0`) during active turns and restores text selection once settled.
- `ReaderPage.tsx` routes Next/Prev buttons and `ArrowLeft`/`ArrowRight` through `BookPresentationHandle.turn()`, while direct jumps (TOC, Search, Bookmarks, Scrubber, Page Input) call `cancelTurn()` and jump immediately.

---

## 7. Mobile Behaviour

- `MobileBook.tsx` preserves single-page portrait presentation, touch swipe navigation, and edge tap zones without desktop 3D strip overhead.
- Added a restrained 200ms CSS slide/fade transition (`slide-next` / `slide-prev`, disabled under `prefers-reduced-motion`).

---

## 8. Performance Observations

- Zero PDF.js page re-renders occur during animation frames; cached `HTMLCanvasElement` textures from `PageTextureCache` are sliced once at turn start.
- Per-frame animation updates only mutate CSS variables (`--tt`, `--td`, `--shade`, `--lit`, `--a1`, `--a2`) on existing DOM refs, avoiding React reconciler work during `rAF`.
- Verified in headless Chrome with `botanical-field-studies.pdf`: smooth transition from `[null, 1]` through 18-strip `.native-curl.next` to `[2, 3]`, and clean resize to mobile `390×844` (`Page 2 of 4`) with `0` console errors.

---

## 9. Files Created and Modified

**Created:**
- [`src/reader/engine/CurlGeometry.ts`](file:///d:/Reader%20Experience/src/reader/engine/CurlGeometry.ts)
- [`src/reader/engine/AnimationController.ts`](file:///d:/Reader%20Experience/src/reader/engine/AnimationController.ts)
- [`src/reader/engine/PageGestureController.ts`](file:///d:/Reader%20Experience/src/reader/engine/PageGestureController.ts)
- [`src/reader/engine/PageCurlEngine.ts`](file:///d:/Reader%20Experience/src/reader/engine/PageCurlEngine.ts)
- [`src/reader/presentation/PageCurlOverlay.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/PageCurlOverlay.tsx)
- [`tests/phase2CurlEngine.test.ts`](file:///d:/Reader%20Experience/tests/phase2CurlEngine.test.ts)

**Modified:**
- [`src/reader/presentation/DesktopBook.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/DesktopBook.tsx)
- [`src/reader/presentation/MobileBook.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/MobileBook.tsx)
- [`src/reader/presentation/PageSurface.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/PageSurface.tsx)
- [`src/reader/presentation/BookPresentation.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/BookPresentation.tsx)
- [`src/reader/ReaderPage.tsx`](file:///d:/Reader%20Experience/src/reader/ReaderPage.tsx)
- [`src/styles/reader.css`](file:///d:/Reader%20Experience/src/styles/reader.css)

---

## 10. Tests Executed & Actual Results

All checks executed after the final production code edit:
- **`npx tsc --noEmit`:** Passed with **0 errors**.
- **`npm test` (`npx tsx --test tests/*.test.ts`):** **49 / 49 tests passing** (`1259.89ms`), including 7 new Phase 2 test suites (`CurlGeometry`, `AnimationController`, `PageCurlEngine`, `PageGestureController`) and all 42 existing tests.
- **`npm run build` (`vite build`):** Passed in **2.21s** (`74 modules transformed`).
- **Headless Chrome CDP Verification (`public/sample-docs/botanical-field-studies.pdf`):**
  - Desktop initial spread: `[null, "1"]`, caption `"Page 1 of 4"`.
  - Mid-turn: `.native-curl.next` active with `18` `.native-strip` elements.
  - Settled spread: `["2", "3"]`, caption `"Pages 2 – 3 of 4"`.
  - Mobile resize (`390×844`): `.native-mobile-book` active, caption `"Page 2 of 4"`.
  - Console errors: `0`.

---

## 11. Known Limitations

- **Native Brass Loupe:** Magnifier integration (`MagnifierRenderer`) in `Adaptive Book` mode was intentionally excluded from Phase 2 and remains scheduled for a subsequent phase.
- **No 60 FPS hardware telemetry claim:** Smooth rAF updates were verified functionally via CDP; dedicated frame-timing telemetry was not profiled in this phase.
