# PHASE 4 — INITIAL DESIGN AUDIT

**Date:** 2026-11-28  
**Scope:** Visual, interaction, magnifier, responsive, and accessibility audit of the native Adaptive Book reader prior to Phase 4 implementation.

---

## 1. Current Appearance & Design Tokens

The native reader in [`src/styles/reader.css`](file:///d:/Reader%20Experience/src/styles/reader.css) and [`src/styles/tokens.css`](file:///d:/Reader%20Experience/src/styles/tokens.css) uses Livre's Bohemian Editorial palette:
- **Ground:** `#F2EDE3` (`--parchment`) with subtle warm radial washes.
- **Surfaces:** `#FBF7EF` (`--warm-ivory`) for chrome, `#FFFFFF` for `Faithful PDF`, `#F5EEDF` with procedural laid-paper grain for `Printed on Paper`.
- **Inks & Accents:** `#332820` (`--espresso`), `#737B5D` (`--olive`), `#B76549` (`--terracotta`), `#B59A62` (`--antique-brass`).

### Visual Gaps Identified
1. **Book Edge & Thickness Cues:** `.native-book-spread-frame` has a flat 1px border; adding subtle layered page-stack edge lines on the outer left/right fore-edges and refined inner-binding curvature shading in [`BookSpine.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/BookSpine.tsx) will make the spread read as a physical bound volume.
2. **Page-Curl Continuity:** [`PageCurlOverlay.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/PageCurlOverlay.tsx) can be refined with a subtle outer-edge mask/softness on the turning leaf and smoother underside shadow falloff (`--a1`, `--a2`) so stationary and turning sheets blend seamlessly.

---

## 2. Classic 3D Book Loupe Analysis

In [`public/landing-pages/livre-book-renderer.html`](file:///d:/Reader%20Experience/public/landing-pages/livre-book-renderer.html):
- **Visual Identity:** Circular antique brass bezel (`#FFF9EB` → `#C5A974` → `#856C42` → `#FAF2DE`), walnut/dark inner rim (`rgba(65, 48, 22, 0.55)`), subtle lens dome speculars, turned hardwood & brass handle at `45°`, and `2.3×` magnification (`MAG = 2.3`).
- **Iframe Limitation:** Relies on `zoomInner.appendChild(c.cloneNode(true))` + CSS `radial-gradient` `mask-image`. Cloning `<canvas>` elements does **not** copy bitmap pixels in HTML5, making `cloneNode(true)` incompatible with our native `<canvas>`-backed `PageSurface`.
- **Proposed Native Solution (`MagnifierRenderer.ts`):** Render magnified regions directly onto a single dedicated `<canvas>` inside the circular lens by sampling from `PageTextureCache` / `PDFPageRenderer` via `ctx.drawImage()`. Supports straddling the central spine, both `faithful` and `printed` modes, stage clamping, pointer drag/hover, keyboard nudging, and automatic hiding during active curls or on touch devices.

---

## 3. Responsive & Tablet Limitations

- **Tablet Portrait (`768×1024`, `820×1180`):** [`BookLayoutEngine.ts`](file:///d:/Reader%20Experience/src/reader/engine/BookLayoutEngine.ts) currently uses `DEFAULT_MIN_READABLE_PAGE_WIDTH = 300`, causing `768×1024` (`availW / 2 = 344px`) and `820×1180` (`370px`) to select `desktop-spread`, squeezing two narrow pages onto a portrait screen.
- **Proposed Refinement:** Raise `DEFAULT_MIN_READABLE_PAGE_WIDTH` to `400px` so portrait tablets automatically adapt to `mobile-single` (~680–730px wide) while landscape tablets (`1024×768`, `1180×820`) and desktops (`1280×800`, `1440×900`) use `desktop-spread`.
- **Mobile Controls:** Keep [`MobileBook.tsx`](file:///d:/Reader%20Experience/src/reader/presentation/MobileBook.tsx) uncluttered, ensure `44px` touch targets on stage/bottom controls, and prevent the loupe from activating on coarse touch pointers.

---

## 4. Accessibility & Input Plan

- Add `tabIndex={0}` and keyboard arrow nudging to the native Brass Loupe when enabled.
- Add `aria-pressed` and clear labels on all toggles; ensure `prefers-reduced-motion` is respected across curl, mobile slide, and loupe easing.
- Preserve `ReaderPage.tsx` `isInput` guards so shortcuts never interfere with text inputs.
