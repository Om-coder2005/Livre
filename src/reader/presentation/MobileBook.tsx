import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { PDFPageRenderer } from '../engine/PDFPageRenderer';
import { PaperAppearanceMode } from '../engine/PageTextureCache';
import { BookDimensions } from '../engine/BookLayoutEngine';
import { PageSurface } from './PageSurface';

interface MobileBookProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  renderer: PDFPageRenderer;
  pageNum: number;
  dimensions: BookDimensions;
  paperMode: PaperAppearanceMode;
  canGoPrev: boolean;
  canGoNext: boolean;
  onPrev: () => void;
  onNext: () => void;
}

export const MobileBook: React.FC<MobileBookProps> = ({
  pdfDoc,
  renderer,
  pageNum,
  dimensions,
  paperMode,
  canGoPrev,
  canGoNext,
  onPrev,
  onNext,
}) => {
  const swipeStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const prevPageRef = useRef<number>(pageNum);
  const [slideDir, setSlideDir] = useState<'none' | 'next' | 'prev'>('none');

  useEffect(() => {
    if (prevPageRef.current !== pageNum) {
      setSlideDir(pageNum > prevPageRef.current ? 'next' : 'prev');
      prevPageRef.current = pageNum;
      const timer = setTimeout(() => setSlideDir('none'), 220);
      return () => clearTimeout(timer);
    }
  }, [pageNum]);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    swipeStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      time: performance.now(),
    };
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start) return;

    const sel = window.getSelection();
    if (sel && sel.toString().length > 0) return;

    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const elapsed = performance.now() - start.time;

    // Horizontal swipe gesture (>= 42px horizontal, predominantly horizontal, within 600ms)
    if (Math.abs(dx) >= 42 && Math.abs(dx) > Math.abs(dy) * 1.4 && elapsed < 600) {
      if (dx < 0 && canGoNext) {
        onNext();
      } else if (dx > 0 && canGoPrev) {
        onPrev();
      }
    }
  };

  return (
    <div
      className={`native-mobile-book ${paperMode === 'printed' ? 'is-printed' : 'is-faithful'} ${slideDir !== 'none' ? `slide-${slideDir}` : ''}`}
      style={{
        width: `${dimensions.pageWidth}px`,
        height: `${dimensions.pageHeight}px`,
      }}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      role="region"
      aria-label="Single page view"
    >
      <PageSurface
        pdfDoc={pdfDoc}
        renderer={renderer}
        pageNum={pageNum}
        width={dimensions.pageWidth}
        height={dimensions.pageHeight}
        dpr={dimensions.renderScale}
        paperMode={paperMode}
        side="single"
      />

      {canGoPrev && (
        <button
          type="button"
          className="native-edge-zone prev"
          onClick={onPrev}
          aria-label="Previous page"
        />
      )}
      {canGoNext && (
        <button
          type="button"
          className="native-edge-zone next"
          onClick={onNext}
          aria-label="Next page"
        />
      )}
    </div>
  );
};
