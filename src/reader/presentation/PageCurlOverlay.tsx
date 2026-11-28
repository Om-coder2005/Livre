import React, { useEffect, useRef } from 'react';
import { PDFPageRenderer } from '../engine/PDFPageRenderer';
import { PaperAppearanceMode } from '../engine/PageTextureCache';
import { CurlGeometry, CurlFrameState, DEFAULT_STRIP_COUNT } from '../engine/CurlGeometry';
import { CurlSheetMapping } from '../engine/PageCurlEngine';

export interface PageCurlOverlayProps {
  mapping: CurlSheetMapping;
  renderer: PDFPageRenderer;
  pageWidth: number;
  pageHeight: number;
  dpr: number;
  paperMode: PaperAppearanceMode;
  stripCount?: number;
  onControllerReady: (applyFrame: (frame: CurlFrameState) => void) => void;
}

/**
 * Renders the 18-strip nested 3D curved leaf for an active page turn.
 * Strip canvas slices are painted once per turn from cached PDF textures;
 * per-frame updates mutate CSS custom properties directly on DOM refs
 * without triggering React re-renders.
 */
export const PageCurlOverlay: React.FC<PageCurlOverlayProps> = ({
  mapping,
  renderer,
  pageWidth,
  pageHeight,
  dpr,
  paperMode,
  stripCount = DEFAULT_STRIP_COUNT,
  onControllerReady,
}) => {
  const curlRootRef = useRef<HTMLDivElement>(null);
  const stripRefs = useRef<Array<HTMLDivElement | null>>([]);
  const frontCanvasRefs = useRef<Array<HTMLCanvasElement | null>>([]);
  const backCanvasRefs = useRef<Array<HTMLCanvasElement | null>>([]);

  // Expose imperative per-frame CSS variable updater
  useEffect(() => {
    const applyFrame = (frame: CurlFrameState) => {
      const root = curlRootRef.current;
      if (!root) return;

      root.style.setProperty('--tt', `${frame.ttDeg.toFixed(2)}deg`);
      root.style.setProperty('--td', `${frame.tdDeg.toFixed(3)}deg`);
      root.style.setProperty('--shade', frame.shade.toFixed(3));

      for (let i = 0; i < frame.strips.length; i++) {
        const stripEl = stripRefs.current[i];
        if (!stripEl) continue;
        const s = frame.strips[i];
        stripEl.style.setProperty('--lit', s.lit.toFixed(3));
        stripEl.style.setProperty('--a1', s.a1.toFixed(3));
        stripEl.style.setProperty('--a2', s.a2.toFixed(3));
      }
    };

    onControllerReady(applyFrame);
    // Apply initial rest frame at t=0
    applyFrame(CurlGeometry.computeFrame(mapping.dir, 0, { stripCount }));
  }, [mapping.dir, stripCount, onControllerReady]);

  // Paint front and back strip slices once from PageTextureCache / PDFPageRenderer
  useEffect(() => {
    let cancelled = false;

    const paintFaceSlices = (
      sourceCanvas: HTMLCanvasElement | null,
      canvasArray: Array<HTMLCanvasElement | null>,
      isReversedOrder: boolean
    ) => {
      const blankColor = paperMode === 'printed' ? '#F5EEDF' : '#FCFBF9';
      const srcW = sourceCanvas ? sourceCanvas.width : Math.round(pageWidth * dpr);
      const srcH = sourceCanvas ? sourceCanvas.height : Math.round(pageHeight * dpr);
      const srcSliceW = srcW / stripCount;

      for (let i = 0; i < stripCount; i++) {
        const dest = canvasArray[i];
        if (!dest) continue;

        const sliceIndex = isReversedOrder ? stripCount - 1 - i : i;
        const sx = sliceIndex * srcSliceW;
        const destW = Math.max(1, Math.ceil(srcSliceW));
        const destH = Math.max(1, srcH);

        if (dest.width !== destW) dest.width = destW;
        if (dest.height !== destH) dest.height = destH;

        const ctx = dest.getContext('2d');
        if (!ctx) continue;

        if (sourceCanvas && sourceCanvas.width > 0 && sourceCanvas.height > 0) {
          ctx.clearRect(0, 0, destW, destH);
          ctx.drawImage(
            sourceCanvas,
            sx,
            0,
            srcSliceW,
            srcH,
            0,
            0,
            destW,
            destH
          );
        } else {
          ctx.fillStyle = blankColor;
          ctx.fillRect(0, 0, destW, destH);
        }
      }
    };

    const loadFace = async (
      pageNum: number | null,
      canvasArray: Array<HTMLCanvasElement | null>,
      isReversedOrder: boolean
    ) => {
      if (pageNum === null) {
        paintFaceSlices(null, canvasArray, isReversedOrder);
        return;
      }

      const cached = renderer.getCached({
        pageNum,
        targetWidth: pageWidth,
        dpr,
        paperMode,
      });

      if (cached) {
        paintFaceSlices(cached.canvas, canvasArray, isReversedOrder);
        return;
      }

      // Paint paper ground immediately, then fill once async render completes
      paintFaceSlices(null, canvasArray, isReversedOrder);
      if (renderer.isDestroyed()) return;
      try {
        const tex = await renderer.renderPage({
          pageNum,
          targetWidth: pageWidth,
          dpr,
          paperMode,
        });
        if (!cancelled && !renderer.isDestroyed()) {
          paintFaceSlices(tex.canvas, canvasArray, isReversedOrder);
        }
      } catch {
        // Ignore cancelled/destroyed renders
      }
    };

    // For 'next': front is right page (0..N-1), back is left page (N-1..0)
    // For 'prev': front is left page (N-1..0), back is right page (0..N-1)
    const frontReversed = mapping.dir === 'prev';
    const backReversed = mapping.dir === 'next';

    loadFace(mapping.turningFrontPage, frontCanvasRefs.current, frontReversed);
    loadFace(mapping.turningBackPage, backCanvasRefs.current, backReversed);

    return () => {
      cancelled = true;
      for (let i = 0; i < stripCount; i++) {
        const fc = frontCanvasRefs.current[i];
        if (fc) {
          fc.width = 0;
          fc.height = 0;
        }
        const bc = backCanvasRefs.current[i];
        if (bc) {
          bc.width = 0;
          bc.height = 0;
        }
      }
    };
  }, [
    mapping.dir,
    mapping.turningFrontPage,
    mapping.turningBackPage,
    renderer,
    pageWidth,
    pageHeight,
    dpr,
    paperMode,
    stripCount,
  ]);

  // Build nested strip JSX recursively so CSS rotateY(--td) accumulates into a smooth curve
  const renderNestedStrip = (index: number): React.ReactNode => {
    if (index >= stripCount) return null;
    const isEdge = index === stripCount - 1;

    return (
      <div
        key={index}
        ref={(el) => {
          stripRefs.current[index] = el;
        }}
        className={`native-strip ${isEdge ? 'edge' : ''}`}
      >
        <div className="native-face front">
          <canvas
            ref={(el) => {
              frontCanvasRefs.current[index] = el;
            }}
            className="native-strip-canvas"
          />
          <div className="sh" />
          <div className="gl" />
        </div>
        <div className="native-face back">
          <canvas
            ref={(el) => {
              backCanvasRefs.current[index] = el;
            }}
            className="native-strip-canvas"
          />
          <div className="sh" />
          <div className="gl" />
        </div>
        {renderNestedStrip(index + 1)}
      </div>
    );
  };

  return (
    <div
      ref={curlRootRef}
      className={`native-curl ${mapping.dir}`}
      style={
        {
          '--n': stripCount,
          '--pw': `${pageWidth}px`,
        } as React.CSSProperties
      }
      aria-hidden="true"
    >
      {renderNestedStrip(0)}
    </div>
  );
};
