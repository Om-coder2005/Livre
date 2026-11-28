import { CachedPageTexture, PaperAppearanceMode } from './PageTextureCache';

export const DEFAULT_LOUPE_MAGNIFICATION = 2.3;

export interface LoupeBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface LoupeCoords {
  x: number;
  y: number;
}

/**
 * Pure geometry & canvas rendering engine for the native Antique Brass Loupe.
 * Samples directly from PageTextureCache canvases without DOM cloning.
 */
export class MagnifierRenderer {
  public static computeLoupeSize(spreadWidth: number): number {
    return Math.round(Math.max(124, Math.min(176, spreadWidth * 0.165)));
  }

  public static getDefaultPosition(
    spreadWidth: number,
    spreadHeight: number
  ): LoupeCoords {
    const size = this.computeLoupeSize(spreadWidth);
    const r = size / 2;
    return {
      x: Math.max(r, spreadWidth - r * 1.35),
      y: Math.max(r, spreadHeight - r * 1.35),
    };
  }

  public static clampPosition(
    x: number,
    y: number,
    spreadWidth: number,
    spreadHeight: number,
    loupeSize: number
  ): LoupeCoords {
    const r = loupeSize / 2;
    const pad = Math.min(16, r * 0.25);
    const minX = -pad + r * 0.4;
    const maxX = spreadWidth + pad - r * 0.4;
    const minY = -pad + r * 0.4;
    const maxY = spreadHeight + pad - r * 0.4;

    return {
      x: Math.max(minX, Math.min(maxX, x)),
      y: Math.max(minY, Math.min(maxY, y)),
    };
  }

  /**
   * Renders the magnified circular view centered at (centerX, centerY) in
   * spread CSS coordinates onto the dedicated lens canvas.
   */
  public static renderLens(params: {
    ctx: CanvasRenderingContext2D;
    lensCssSize: number;
    dpr: number;
    centerX: number;
    centerY: number;
    pageWidth: number;
    pageHeight: number;
    magnification?: number;
    paperMode: PaperAppearanceMode;
    leftTexture?: CachedPageTexture;
    rightTexture?: CachedPageTexture;
  }): void {
    const {
      ctx,
      lensCssSize,
      dpr,
      centerX,
      centerY,
      pageWidth,
      pageHeight,
      magnification = DEFAULT_LOUPE_MAGNIFICATION,
      paperMode,
      leftTexture,
      rightTexture,
    } = params;

    const pixelSize = Math.max(1, Math.round(lensCssSize * dpr));
    const canvas = ctx.canvas;
    if (canvas.width !== pixelSize || canvas.height !== pixelSize) {
      canvas.width = pixelSize;
      canvas.height = pixelSize;
    }

    ctx.save();
    ctx.clearRect(0, 0, pixelSize, pixelSize);

    // Base paper ground inside the lens
    ctx.fillStyle = paperMode === 'printed' ? '#F5EEDF' : '#FFFFFF';
    ctx.fillRect(0, 0, pixelSize, pixelSize);

    // Source region in spread CSS coordinates
    const srcCssSpan = lensCssSize / magnification;
    const srcCssHalf = srcCssSpan / 2;
    const srcLeft = centerX - srcCssHalf;
    const srcTop = centerY - srcCssHalf;
    const srcRight = centerX + srcCssHalf;
    const srcBottom = centerY + srcCssHalf;

    const drawPageSlice = (
      tex: CachedPageTexture | undefined,
      pageOriginX: number
    ) => {
      if (!tex || tex.canvas.width === 0 || tex.canvas.height === 0) return;

      const pageLeft = pageOriginX;
      const pageRight = pageOriginX + pageWidth;
      const ix0 = Math.max(srcLeft, pageLeft);
      const ix1 = Math.min(srcRight, pageRight);
      const iy0 = Math.max(srcTop, 0);
      const iy1 = Math.min(srcBottom, pageHeight);

      if (ix1 <= ix0 || iy1 <= iy0) return;

      const scaleX = tex.canvas.width / pageWidth;
      const scaleY = tex.canvas.height / pageHeight;

      const sx = (ix0 - pageOriginX) * scaleX;
      const sy = iy0 * scaleY;
      const sw = (ix1 - ix0) * scaleX;
      const sh = (iy1 - iy0) * scaleY;

      const dx = ((ix0 - srcLeft) / srcCssSpan) * pixelSize;
      const dy = ((iy0 - srcTop) / srcCssSpan) * pixelSize;
      const dw = ((ix1 - ix0) / srcCssSpan) * pixelSize;
      const dh = ((iy1 - iy0) / srcCssSpan) * pixelSize;

      ctx.drawImage(tex.canvas, sx, sy, sw, sh, dx, dy, dw, dh);
    };

    // Left page occupies [0, pageWidth], Right page occupies [pageWidth, 2 * pageWidth]
    drawPageSlice(leftTexture, 0);
    drawPageSlice(rightTexture, pageWidth);

    // Subtle spine crease inside the lens if straddling the center binding
    if (srcLeft < pageWidth && srcRight > pageWidth) {
      const spineX = ((pageWidth - srcLeft) / srcCssSpan) * pixelSize;
      const grad = ctx.createLinearGradient(spineX - 10 * dpr, 0, spineX + 10 * dpr, 0);
      grad.addColorStop(0, 'rgba(44, 32, 18, 0)');
      grad.addColorStop(0.5, 'rgba(35, 25, 16, 0.25)');
      grad.addColorStop(1, 'rgba(44, 32, 18, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(spineX - 10 * dpr, 0, 20 * dpr, pixelSize);
    }

    ctx.restore();
  }
}
