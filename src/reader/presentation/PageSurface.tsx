import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { PDFPageRenderer, isCancellationOrTeardownError } from '../engine/PDFPageRenderer';
import { PaperAppearanceMode } from '../engine/PageTextureCache';

export interface PageSurfaceProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  renderer: PDFPageRenderer;
  pageNum: number | null;
  width: number;
  height: number;
  dpr: number;
  paperMode: PaperAppearanceMode;
  side: 'left' | 'right' | 'single';
  isTurning?: boolean;
}

export const PageSurface: React.FC<PageSurfaceProps> = ({
  pdfDoc,
  renderer,
  pageNum,
  width,
  height,
  dpr,
  paperMode,
  side,
  isTurning = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerHostRef = useRef<HTMLDivElement>(null);
  const [isRendering, setIsRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    const displayCanvas = canvasRef.current;
    const textHost = textLayerHostRef.current;

    if (pageNum === null || !displayCanvas || width <= 0 || height <= 0 || renderer.isDestroyed()) {
      if (textHost) textHost.innerHTML = '';
      setIsRendering(false);
      setRenderError(null);
      return;
    }

    let cancelled = false;
    let activeTextLayer: pdfjsLib.TextLayer | null = null;
    setRenderError(null);

    const cached = renderer.getCached({
      pageNum,
      targetWidth: width,
      dpr,
      paperMode,
    });

    const paintCanvas = (sourceCanvas: HTMLCanvasElement) => {
      if (cancelled || !displayCanvas) return;
      displayCanvas.width = sourceCanvas.width;
      displayCanvas.height = sourceCanvas.height;
      const ctx = displayCanvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, displayCanvas.width, displayCanvas.height);
        ctx.drawImage(sourceCanvas, 0, 0);
      }
    };

    const mountTextLayer = async (textContent: any) => {
      if (cancelled || !textHost || !textContent) return;
      try {
        const page = await pdfDoc.getPage(pageNum);
        if (cancelled) return;

        const baseVp = page.getViewport({ scale: 1.0 });
        const displayScale = width / baseVp.width;
        const viewport = page.getViewport({ scale: displayScale });

        textHost.innerHTML = '';
        textHost.style.setProperty('--scale-factor', `${viewport.scale}`);

        const textLayer = new pdfjsLib.TextLayer({
          textContentSource: textContent,
          container: textHost,
          viewport,
        });
        activeTextLayer = textLayer;
        await textLayer.render();
      } catch (err: any) {
        if (err?.name !== 'RenderingCancelledException' && !cancelled) {
          console.warn(`TextLayer render error on page ${pageNum}:`, err);
        }
      }
    };

    if (cached) {
      paintCanvas(cached.canvas);
      mountTextLayer(cached.textContent);
      setIsRendering(false);
    } else {
      setIsRendering(true);
      renderer
        .renderPage({
          pageNum,
          targetWidth: width,
          dpr,
          paperMode,
        })
        .then((texture) => {
          if (cancelled || renderer.isDestroyed()) return;
          paintCanvas(texture.canvas);
          setIsRendering(false);
          mountTextLayer(texture.textContent);
        })
        .catch((err) => {
          if (cancelled || renderer.isDestroyed() || isCancellationOrTeardownError(err)) {
            return;
          }
          console.warn(`Page ${pageNum} render failed:`, err);
          setRenderError(`Unable to render page ${pageNum}.`);
          setIsRendering(false);
        });
    }

    return () => {
      cancelled = true;
      if (activeTextLayer) {
        try {
          activeTextLayer.cancel();
        } catch {
          // Ignore cancel errors
        }
      }
      if (displayCanvas) {
        displayCanvas.width = 0;
        displayCanvas.height = 0;
      }
    };
  }, [pdfDoc, renderer, pageNum, width, height, dpr, paperMode]);

  const paperClass = paperMode === 'printed' ? 'paper-printed' : 'paper-faithful';

  return (
    <div
      className={`native-page-surface side-${side} ${paperClass} ${pageNum === null ? 'is-blank' : ''}`}
      style={{ width: `${width}px`, height: `${height}px` }}
      data-page-num={pageNum ?? undefined}
    >
      {pageNum !== null ? (
        <>
          <canvas
            ref={canvasRef}
            className="native-page-canvas"
            style={{ width: `${width}px`, height: `${height}px` }}
          />
          <div
            ref={textLayerHostRef}
            className={`textLayer native-text-layer ${isTurning ? 'is-turning' : ''}`}
            style={{ width: `${width}px`, height: `${height}px` }}
          />
          {isRendering && <div className="native-page-shimmer" aria-hidden="true" />}
          {renderError && (
            <div className="native-page-error" role="alert">
              <span>{renderError}</span>
            </div>
          )}
        </>
      ) : (
        <div className="native-blank-page" aria-hidden="true" />
      )}
    </div>
  );
};
