# INVESTIGATION — YELLOWISH OVERLAY DURING PAGE-TURN ANIMATIONS

**Date:** 2026-11-28  
**Scope:** Root-cause analysis, browser evidence, CSS fix, and regression verification for the intermittent yellowish tint observed during page-turn animations in Livre's native Adaptive Book reader.

---

## 1. Root Cause

The yellowish/sepia tint was **not** caused by `CurlGeometry.ts`, `AnimationController.ts`, `PageTextureCache` leaks, or `Printed on Paper` background contamination.

It was caused by **hardcoded warm sepia and cream-yellow CSS colors** inherited from the Meng To Sketchbook reference (`meng-to-sketchbook.html`, whose artwork had a warm cream/sepia paper base) and applied unconditionally to all turns in [`src/styles/reader.css`](file:///d:/Reader%20Experience/src/styles/reader.css):

1. **`.native-face .sh` (Strip Shadow Layer):** Used `rgba(58, 43, 20, var(--a1/a2))` (`R=58, G=43, B=20`, nearly 3× red/green over blue) at up to `0.62` opacity mid-turn.
2. **`.native-face .gl` (Strip Specular Highlight):** Used `#fffaf0` (`rgb(255, 250, 240)`, warm cream-yellow) at up to `0.18` opacity.
3. **`.native-turn-gutter-shade` (Stationary Gutter Shadow):** Used `rgba(52, 38, 20, 0.28)` (`R=52, G=38, B=20`) over stationary white pages.

Because `--shade = sin(πt)` and `--a1 = (1 - |cos(tt - i·td)|) · 0.62` peak mid-turn (`t ≈ 0.3–0.7`) and return to `0` at rest (`t = 0`, `t = 1`), the yellowish wash appeared intermittently during active page turns on clean white **Faithful PDF** pages.

---

## 2. Browser Reproduction Evidence (Before Fix)

Captured in headless Chrome on a clean white `#FFFFFF` 5-page PDF in **Faithful PDF** mode mid-turn:

```json
{
  "shadeVar": "0.941",
  "a1Var": "0.485",
  "a2Var": "0.523",
  "shBg": "linear-gradient(90deg, rgba(58, 43, 20, 0.486), rgba(58, 43, 20, 0.52))",
  "glBg": "rgb(255, 250, 240)",
  "gutterBg": "linear-gradient(270deg, rgba(52, 38, 20, 0.28), rgba(52, 38, 20, 0) 85%)"
}
```

At `0.52` opacity of `rgba(58, 43, 20)` over `#FFFFFF`, the resulting pixel color shifts to `rgb(153, 145, 133)` (`R - B = +20`), creating a visible tan/yellowish cast.

---

## 3. Distinction: Intentional Warm Paper vs. Accidental Contamination

- **Faithful PDF (`is-faithful`):** Must preserve original PDF colors on pure `#FFFFFF` paper with **neutral** shadows and pure white highlights. Sepia/yellow shading is accidental contamination here.
- **Printed on Paper (`is-printed`):** Intentionally uses `#F5EEDF` laid paper; even here, toning the shadow from `rgba(58, 43, 20)` to a restrained warm-neutral `rgba(44, 38, 32)` with `#FFFDF9` highlights prevents muddy yellowing while preserving warm paper depth.

---

## 4. Fix Applied

Updated [`src/styles/reader.css`](file:///d:/Reader%20Experience/src/styles/reader.css) without modifying `CurlGeometry.ts` or `AnimationController.ts`:
- **Faithful PDF (`.native-desktop-book` default):**
  - `.native-face .sh`: `rgba(24, 26, 30, var(--a1/a2))` (neutral charcoal, `R ≈ G ≈ B`)
  - `.native-face .gl`: `#FFFFFF` at `0.14` max opacity
  - `.native-turn-gutter-shade`: `rgba(24, 26, 30, 0.22)` / `0.20`
- **Printed on Paper (`.native-desktop-book.is-printed`):**
  - `.native-face .sh`: `rgba(44, 38, 32, var(--a1/a2))`
  - `.native-face .gl`: `#FFFDF9` at `0.16` max opacity
  - `.native-turn-gutter-shade`: `rgba(44, 38, 32, 0.24)` / `0.22`

---

## 5. Regression & Verification Results

- **`npx tsc --noEmit`:** **0 errors**
- **`npm test`:** **61 / 61 passing** (`1368.15ms`)
- **`npm run build`:** **Succeeded** (`76 modules transformed` in `2.89s`)
- **Headless Chrome Verification (Clean White 5-page PDF in Faithful PDF mode):**
  - Forward `[null, 1] -> [2, 3]`: `shBg` = `rgba(24, 26, 30, ...)`, `glBg` = `rgb(255, 255, 255)`, `gutterBg` = `rgba(24, 26, 30, 0.22)`
  - Forward `[2, 3] -> [4, 5]` (odd final page): `shBg` = `rgba(24, 26, 30, ...)`, `glBg` = `rgb(255, 255, 255)`
  - Reverse `[4, 5] -> [2, 3]`: `shBg` = `rgba(24, 26, 30, ...)`, `glBg` = `rgb(255, 255, 255)`, `gutterBg` = `rgba(24, 26, 30, 0.2)`
