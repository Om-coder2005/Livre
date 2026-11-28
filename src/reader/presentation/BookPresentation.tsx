import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { BookLayoutEngine, PresentationMode } from '../engine/BookLayoutEngine';
import { PDFPageRenderer } from '../engine/PDFPageRenderer';
import { PaperAppearanceMode } from '../engine/PageTextureCache';
import { TurnDirection } from '../engine/CurlGeometry';
import { DesktopBook, DesktopBookHandle } from './DesktopBook';
import { MobileBook } from './MobileBook';

export interface BookPresentationHandle {
  turn: (dir: TurnDirection) => void;
  cancelTurn: () => void;
}

export interface BookPresentationProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  currentPage: number;
  onPageChange: (newPage: number) => void;
  onLayoutModeChange?: (mode: PresentationMode) => void;
  zoom: number;
  paperMode: PaperAppearanceMode;
  loupeEnabled?: boolean;
}

export const BookPresentation = forwardRef<BookPresentationHandle, BookPresentationProps>(
  ({ pdfDoc, currentPage, onPageChange, onLayoutModeChange, zoom, paperMode, loupeEnabled = false }, ref) => {
    const stageRef = useRef<HTMLDivElement>(null);
    const desktopBookRef = useRef<DesktopBookHandle>(null);

    const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({
      width: typeof window !== 'undefined' ? window.innerWidth : 1280,
      height: typeof window !== 'undefined' ? Math.max(400, window.innerHeight - 96) : 720,
    });
    const [pageAspectRatio, setPageAspectRatio] = useState<number>(0.707);

    // Create and manage PDFPageRenderer strictly inside useEffect so React 18
    // StrictMode mount/unmount/remount cycles always receive a live instance.
    const [renderer, setRenderer] = useState<PDFPageRenderer | null>(null);
    useEffect(() => {
      const instance = new PDFPageRenderer(pdfDoc);
      setRenderer(instance);
      return () => {
        instance.destroy();
        setRenderer((prev) => (prev === instance ? null : prev));
      };
    }, [pdfDoc]);

    // Invalidate mismatched paperMode textures without destroying shared renderer
    useEffect(() => {
      if (!renderer || renderer.isDestroyed()) return;
      renderer.setPaperMode(paperMode);
    }, [renderer, paperMode]);

    // Measure intrinsic aspect ratio from first PDF page
    useEffect(() => {
      let cancelled = false;
      pdfDoc
        .getPage(1)
        .then((page) => {
          if (cancelled) return;
          const vp = page.getViewport({ scale: 1.0 });
          if (vp.width > 0 && vp.height > 0) {
            setPageAspectRatio(vp.width / vp.height);
          }
        })
        .catch(() => {
          // Fallback to A4/portrait 0.707
        });
      return () => {
        cancelled = true;
      };
    }, [pdfDoc]);

    // Observe actual available stage width & height
    useEffect(() => {
      const el = stageRef.current;
      if (!el) return;

      const updateSize = (w: number, h: number) => {
        if (w > 0 && h > 0) {
          setContainerSize((prev) =>
            Math.abs(prev.width - w) > 2 || Math.abs(prev.height - h) > 2
              ? { width: Math.round(w), height: Math.round(h) }
              : prev
          );
        }
      };

      const rect = el.getBoundingClientRect();
      updateSize(rect.width, rect.height);

      if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver((entries) => {
          for (const entry of entries) {
            updateSize(entry.contentRect.width, entry.contentRect.height);
          }
        });
        observer.observe(el);
        return () => observer.disconnect();
      }

      const onResize = () => {
        const r = el.getBoundingClientRect();
        updateSize(r.width, r.height);
      };
      window.addEventListener('resize', onResize);
      return () => window.removeEventListener('resize', onResize);
    }, []);

    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;

    const dimensions = useMemo(
      () =>
        BookLayoutEngine.calculateDimensions({
          containerWidth: containerSize.width,
          containerHeight: containerSize.height,
          pageAspectRatio,
          zoom,
          dpr,
        }),
      [containerSize.width, containerSize.height, pageAspectRatio, zoom, dpr]
    );

    useEffect(() => {
      onLayoutModeChange?.(dimensions.mode);
    }, [dimensions.mode, onLayoutModeChange]);

    const totalPages = pdfDoc.numPages;
    const spreadIndex = BookLayoutEngine.getSpreadIndexForPage(
      currentPage,
      totalPages,
      dimensions.mode
    );
    const spread = BookLayoutEngine.getSpread(spreadIndex, totalPages, dimensions.mode);

    const prevTarget = BookLayoutEngine.getPrevPageTarget(currentPage, totalPages, dimensions.mode);
    const nextTarget = BookLayoutEngine.getNextPageTarget(currentPage, totalPages, dimensions.mode);

    const handlePrev = () => {
      if (dimensions.mode === 'desktop-spread' && desktopBookRef.current) {
        desktopBookRef.current.triggerTurn('prev');
        return;
      }
      if (prevTarget !== null) onPageChange(prevTarget);
    };

    const handleNext = () => {
      if (dimensions.mode === 'desktop-spread' && desktopBookRef.current) {
        desktopBookRef.current.triggerTurn('next');
        return;
      }
      if (nextTarget !== null) onPageChange(nextTarget);
    };

    useImperativeHandle(
      ref,
      () => ({
        turn: (dir: TurnDirection) => {
          if (dir === 'next') handleNext();
          else handlePrev();
        },
        cancelTurn: () => {
          desktopBookRef.current?.cancelTurn();
        },
      })
    );

    // Priority prefetching for adjacent spreads
    useEffect(() => {
      if (!renderer || renderer.isDestroyed()) return;
      const timer = setTimeout(() => {
        if (!renderer.isDestroyed()) {
          renderer.prefetchAround(
            currentPage,
            dimensions.mode,
            dimensions.pageWidth,
            dimensions.renderScale,
            paperMode
          );
        }
      }, 120);
      return () => clearTimeout(timer);
    }, [
      renderer,
      currentPage,
      dimensions.mode,
      dimensions.pageWidth,
      dimensions.renderScale,
      paperMode,
    ]);

    const captionText = useMemo(() => {
      if (dimensions.mode === 'mobile-single') {
        return `Page ${currentPage} of ${totalPages}`;
      }
      if (spread.leftPage === null && spread.rightPage !== null) {
        return `Page ${spread.rightPage} of ${totalPages}`;
      }
      if (spread.leftPage !== null && spread.rightPage === null) {
        return `Page ${spread.leftPage} of ${totalPages}`;
      }
      if (spread.leftPage !== null && spread.rightPage !== null) {
        return `Pages ${spread.leftPage} – ${spread.rightPage} of ${totalPages}`;
      }
      return '';
    }, [dimensions.mode, currentPage, totalPages, spread.leftPage, spread.rightPage]);

    return (
      <div ref={stageRef} className="native-book-stage">
        <div className="native-book-stage-inner">
          {prevTarget !== null ? (
            <button
              type="button"
              className="native-stage-arrow left"
              onClick={handlePrev}
              aria-label="Previous spread"
              title="Previous (←)"
            >
              <svg viewBox="0 0 14 44" width="14" height="44" fill="none" aria-hidden="true">
                <polyline
                  points="11,3 3,22 11,41"
                  stroke="currentColor"
                  strokeWidth="1.35"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          ) : (
            <span className="native-stage-arrow-spacer" aria-hidden="true" />
          )}

          <div className="native-book-viewport">
            {renderer && (dimensions.mode === 'desktop-spread' ? (
              <DesktopBook
                ref={desktopBookRef}
                pdfDoc={pdfDoc}
                renderer={renderer}
                spread={spread}
                totalPages={totalPages}
                dimensions={dimensions}
                paperMode={paperMode}
                loupeEnabled={loupeEnabled}
                canGoPrev={prevTarget !== null}
                canGoNext={nextTarget !== null}
                onSpreadCommitted={onPageChange}
              />
            ) : (
              <MobileBook
                pdfDoc={pdfDoc}
                renderer={renderer}
                pageNum={BookLayoutEngine.clampPage(currentPage, totalPages)}
                dimensions={dimensions}
                paperMode={paperMode}
                canGoPrev={prevTarget !== null}
                canGoNext={nextTarget !== null}
                onPrev={handlePrev}
                onNext={handleNext}
              />
            ))}
          </div>

          {nextTarget !== null ? (
            <button
              type="button"
              className="native-stage-arrow right"
              onClick={handleNext}
              aria-label="Next spread"
              title="Next (→)"
            >
              <svg viewBox="0 0 14 44" width="14" height="44" fill="none" aria-hidden="true">
                <polyline
                  points="3,3 11,22 3,41"
                  stroke="currentColor"
                  strokeWidth="1.35"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          ) : (
            <span className="native-stage-arrow-spacer" aria-hidden="true" />
          )}
        </div>

        {captionText && (
          <div className="native-book-caption" aria-live="polite">
            {captionText}
          </div>
        )}
      </div>
    );
  }
);
