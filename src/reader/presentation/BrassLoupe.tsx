import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PDFPageRenderer } from '../engine/PDFPageRenderer';
import { PaperAppearanceMode } from '../engine/PageTextureCache';
import {
  DEFAULT_LOUPE_MAGNIFICATION,
  LoupeCoords,
  MagnifierRenderer,
} from '../engine/MagnifierRenderer';

export interface BrassLoupeProps {
  enabled: boolean;
  isTurning: boolean;
  renderer: PDFPageRenderer;
  leftPage: number | null;
  rightPage: number | null;
  pageWidth: number;
  pageHeight: number;
  spreadWidth: number;
  spreadHeight: number;
  dpr: number;
  paperMode: PaperAppearanceMode;
}

export const BrassLoupe: React.FC<BrassLoupeProps> = ({
  enabled,
  isTurning,
  renderer,
  leftPage,
  rightPage,
  pageWidth,
  pageHeight,
  spreadWidth,
  spreadHeight,
  dpr,
  paperMode,
}) => {
  const lensCanvasRef = useRef<HTMLCanvasElement>(null);
  const grabRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
  } | null>(null);

  const loupeSize = MagnifierRenderer.computeLoupeSize(spreadWidth);
  const radius = loupeSize / 2;

  const [pos, setPos] = useState<LoupeCoords>(() =>
    MagnifierRenderer.getDefaultPosition(spreadWidth, spreadHeight)
  );
  const [isHeld, setIsHeld] = useState(false);

  // Re-clamp loupe position when spread dimensions change
  useEffect(() => {
    setPos((prev) =>
      MagnifierRenderer.clampPosition(
        prev.x,
        prev.y,
        spreadWidth,
        spreadHeight,
        loupeSize
      )
    );
  }, [spreadWidth, spreadHeight, loupeSize]);

  // Draw magnified PDF content from PageTextureCache onto dedicated lens canvas
  const drawLens = useCallback(() => {
    const canvas = lensCanvasRef.current;
    if (!canvas || !enabled || isTurning) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bezelPad = loupeSize * 0.058;
    const innerCssSize = Math.max(16, Math.round(loupeSize - bezelPad * 2));

    const leftTex =
      leftPage !== null
        ? renderer.getCached({
            pageNum: leftPage,
            targetWidth: pageWidth,
            dpr,
            paperMode,
          })
        : undefined;
    const rightTex =
      rightPage !== null
        ? renderer.getCached({
            pageNum: rightPage,
            targetWidth: pageWidth,
            dpr,
            paperMode,
          })
        : undefined;

    MagnifierRenderer.renderLens({
      ctx,
      lensCssSize: innerCssSize,
      dpr,
      centerX: pos.x,
      centerY: pos.y,
      pageWidth,
      pageHeight,
      magnification: DEFAULT_LOUPE_MAGNIFICATION,
      paperMode,
      leftTexture: leftTex,
      rightTexture: rightTex,
    });
  }, [
    enabled,
    isTurning,
    loupeSize,
    leftPage,
    rightPage,
    renderer,
    pageWidth,
    pageHeight,
    dpr,
    paperMode,
    pos.x,
    pos.y,
  ]);

  useEffect(() => {
    drawLens();
  }, [drawLens]);

  // Release lens canvas backing store on disable or unmount
  useEffect(() => {
    if (!enabled || isTurning) {
      if (lensCanvasRef.current) {
        lensCanvasRef.current.width = 0;
        lensCanvasRef.current.height = 0;
      }
    }
    return () => {
      if (lensCanvasRef.current) {
        lensCanvasRef.current.width = 0;
        lensCanvasRef.current.height = 0;
      }
    };
  }, [enabled, isTurning]);

  // Redraw once async page textures finish rendering
  useEffect(() => {
    if (!enabled || isTurning || renderer.isDestroyed()) return;
    let cancelled = false;
    const promises: Promise<any>[] = [];
    if (leftPage !== null && !renderer.getCached({ pageNum: leftPage, targetWidth: pageWidth, dpr, paperMode })) {
      promises.push(renderer.renderPage({ pageNum: leftPage, targetWidth: pageWidth, dpr, paperMode }).catch(() => {}));
    }
    if (rightPage !== null && !renderer.getCached({ pageNum: rightPage, targetWidth: pageWidth, dpr, paperMode })) {
      promises.push(renderer.renderPage({ pageNum: rightPage, targetWidth: pageWidth, dpr, paperMode }).catch(() => {}));
    }
    if (promises.length > 0) {
      Promise.all(promises).then(() => {
        if (!cancelled && !renderer.isDestroyed()) drawLens();
      });
    }
    return () => {
      cancelled = true;
    };
  }, [enabled, isTurning, leftPage, rightPage, renderer, pageWidth, dpr, paperMode, drawLens]);

  if (!enabled || isTurning) {
    return null;
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.pointerType === 'touch') return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    grabRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: pos.x,
      startY: pos.y,
    };
    setIsHeld(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = grabRef.current;
    if (!g) return;
    e.stopPropagation();
    const next = MagnifierRenderer.clampPosition(
      g.startX + (e.clientX - g.startClientX),
      g.startY + (e.clientY - g.startClientY),
      spreadWidth,
      spreadHeight,
      loupeSize
    );
    setPos(next);
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!grabRef.current) return;
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}
    grabRef.current = null;
    setIsHeld(false);
  };

  // Keyboard accessibility: arrow keys move the focused loupe without turning pages
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 40 : 16;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return;

    e.preventDefault();
    e.stopPropagation();
    setPos((prev) =>
      MagnifierRenderer.clampPosition(
        prev.x + dx,
        prev.y + dy,
        spreadWidth,
        spreadHeight,
        loupeSize
      )
    );
  };

  return (
    <div
      className={`native-loupe ${isHeld ? 'held' : ''}`}
      style={
        {
          '--lr': `${loupeSize}px`,
          transform: `translate3d(${(pos.x - radius).toFixed(1)}px, ${(pos.y - radius).toFixed(1)}px, 0)`,
        } as React.CSSProperties
      }
      role="application"
      tabIndex={0}
      aria-label="Antique Brass Loupe magnifier. Use arrow keys or drag to inspect the page."
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onKeyDown={handleKeyDown}
    >
      <span className="native-loupe-grip" aria-hidden="true" />
      <span className="native-loupe-ring">
        <span className="native-loupe-lens">
          <canvas ref={lensCanvasRef} className="native-loupe-canvas" />
        </span>
      </span>
    </div>
  );
};
