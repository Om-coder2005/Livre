import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { PDFPageRenderer } from '../engine/PDFPageRenderer';
import { PaperAppearanceMode } from '../engine/PageTextureCache';
import { BookDimensions, BookSpread } from '../engine/BookLayoutEngine';
import { CurlFrameState, TurnDirection } from '../engine/CurlGeometry';
import { AnimationController } from '../engine/AnimationController';
import { PageGestureController } from '../engine/PageGestureController';
import { CurlSheetMapping, PageCurlEngine } from '../engine/PageCurlEngine';
import { PageSurface } from './PageSurface';
import { BookSpine } from './BookSpine';
import { PageCurlOverlay } from './PageCurlOverlay';
import { BrassLoupe } from './BrassLoupe';

export interface DesktopBookHandle {
  triggerTurn: (dir: TurnDirection) => boolean;
  cancelTurn: () => void;
}

interface DesktopBookProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  renderer: PDFPageRenderer;
  spread: BookSpread;
  totalPages: number;
  dimensions: BookDimensions;
  paperMode: PaperAppearanceMode;
  loupeEnabled?: boolean;
  canGoPrev: boolean;
  canGoNext: boolean;
  onSpreadCommitted: (targetPage: number) => void;
}

export const DesktopBook = forwardRef<DesktopBookHandle, DesktopBookProps>(
  (
    {
      pdfDoc,
      renderer,
      spread,
      totalPages,
      dimensions,
      paperMode,
      loupeEnabled = false,
      canGoPrev,
      canGoNext,
      onSpreadCommitted,
    },
    ref
  ) => {
    const bookRootRef = useRef<HTMLDivElement>(null);
    const curlEngineRef = useRef(new PageCurlEngine());
    const animRef = useRef(new AnimationController());
    const gestureRef = useRef(new PageGestureController());
    const applyFrameDomRef = useRef<((frame: CurlFrameState) => void) | null>(null);

    const [activeMapping, setActiveMapping] = useState<CurlSheetMapping | null>(null);

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const applyShadeAndFrame = useCallback((frame: CurlFrameState) => {
      if (bookRootRef.current) {
        bookRootRef.current.style.setProperty('--shade', frame.shade.toFixed(3));
      }
      applyFrameDomRef.current?.(frame);
    }, []);

    const clearTurnState = useCallback(() => {
      animRef.current.cancel();
      gestureRef.current.cancelDrag();
      curlEngineRef.current.clearTurn();
      applyFrameDomRef.current = null;
      if (bookRootRef.current) {
        bookRootRef.current.style.setProperty('--shade', '0');
      }
      setActiveMapping(null);
    }, []);

    // Cleanup on unmount, document change, or paperMode switch
    useEffect(() => {
      return () => {
        clearTurnState();
      };
    }, [pdfDoc, paperMode, clearTurnState]);

    const commitTurn = useCallback(
      (mapping: CurlSheetMapping, fromT: number) => {
        const targetPage =
          mapping.toSpread.leftPage ?? mapping.toSpread.rightPage ?? 1;

        animRef.current.animateTo(
          fromT,
          1,
          (t) => {
            const frame = curlEngineRef.current.updateProgress(t);
            if (frame) applyShadeAndFrame(frame);
          },
          () => {
            curlEngineRef.current.clearTurn();
            applyFrameDomRef.current = null;
            if (bookRootRef.current) {
              bookRootRef.current.style.setProperty('--shade', '0');
            }
            setActiveMapping(null);
            onSpreadCommitted(targetPage);
          },
          { stiffness: 170, damping: 26, reducedMotion }
        );
      },
      [applyShadeAndFrame, onSpreadCommitted, reducedMotion]
    );

    const cancelTurnAnimated = useCallback(
      (fromT: number) => {
        animRef.current.animateTo(
          fromT,
          0,
          (t) => {
            const frame = curlEngineRef.current.updateProgress(t);
            if (frame) applyShadeAndFrame(frame);
          },
          () => {
            curlEngineRef.current.clearTurn();
            applyFrameDomRef.current = null;
            if (bookRootRef.current) {
              bookRootRef.current.style.setProperty('--shade', '0');
            }
            setActiveMapping(null);
          },
          { stiffness: 150, damping: 24, reducedMotion }
        );
      },
      [applyShadeAndFrame, reducedMotion]
    );

    const triggerTurn = useCallback(
      (dir: TurnDirection): boolean => {
        // Settle any in-flight turn immediately before starting the next
        const existing = curlEngineRef.current.getActiveTurn();
        let startFromSpread = spread.spreadIndex;
        if (existing) {
          animRef.current.cancel();
          gestureRef.current.cancelDrag();
          const settledPage =
            existing.mapping.toSpread.leftPage ??
            existing.mapping.toSpread.rightPage ??
            1;
          startFromSpread = existing.mapping.toSpread.spreadIndex;
          curlEngineRef.current.clearTurn();
          onSpreadCommitted(settledPage);
        }

        const turn = curlEngineRef.current.startTurn(
          dir,
          startFromSpread,
          totalPages,
          0
        );
        if (!turn) {
          if (existing) clearTurnState();
          return false;
        }

        setActiveMapping(turn.mapping);
        commitTurn(turn.mapping, 0);
        return true;
      },
      [spread.spreadIndex, totalPages, commitTurn, onSpreadCommitted, clearTurnState]
    );

    useImperativeHandle(
      ref,
      () => ({
        triggerTurn,
        cancelTurn: clearTurnState,
      }),
      [triggerTurn, clearTurnState]
    );

    const handleControllerReady = useCallback(
      (fn: (frame: CurlFrameState) => void) => {
        applyFrameDomRef.current = fn;
        const active = curlEngineRef.current.getActiveTurn();
        if (active) {
          const frame = curlEngineRef.current.updateProgress(active.t);
          if (frame) applyShadeAndFrame(frame);
        }
      },
      [applyShadeAndFrame]
    );

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;

      const targetEl = e.target as HTMLElement | null;
      const isEdgeZone = Boolean(targetEl?.closest('.native-edge-zone'));
      const isTextSpan = Boolean(
        targetEl?.closest('.native-text-layer span')
      );

      // Allow normal text selection unless pointer is on outer edge/corner zone
      if (isTextSpan && !isEdgeZone) return;

      const rect = bookRootRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;

      const relX = (e.clientX - rect.left) / rect.width;
      const relY = (e.clientY - rect.top) / rect.height;
      const inOuterMargin = relX <= 0.18 || relX >= 0.82 || relY <= 0.08 || relY >= 0.92;

      if (!isEdgeZone && !inOuterMargin) return;

      const dir: TurnDirection = relX > 0.5 ? 'next' : 'prev';
      if ((dir === 'next' && !canGoNext) || (dir === 'prev' && !canGoPrev)) {
        return;
      }

      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);

      // Settle any in-flight turn before starting drag
      const existing = curlEngineRef.current.getActiveTurn();
      let fromSpread = spread.spreadIndex;
      if (existing) {
        animRef.current.cancel();
        const settledPage =
          existing.mapping.toSpread.leftPage ??
          existing.mapping.toSpread.rightPage ??
          1;
        fromSpread = existing.mapping.toSpread.spreadIndex;
        curlEngineRef.current.clearTurn();
        onSpreadCommitted(settledPage);
      }

      const turn = curlEngineRef.current.startTurn(dir, fromSpread, totalPages, 0);
      if (!turn) {
        if (existing) clearTurnState();
        return;
      }

      animRef.current.beginDrag();
      gestureRef.current.startDrag(
        e.pointerId,
        dir,
        e.clientX,
        rect.width,
        performance.now(),
        0
      );
      setActiveMapping(turn.mapping);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!gestureRef.current.isDragging()) return;
      const nextT = gestureRef.current.updateDrag(e.clientX, performance.now());
      if (nextT === null) return;

      const frame = curlEngineRef.current.updateProgress(nextT);
      if (frame) applyShadeAndFrame(frame);
    };

    const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!gestureRef.current.isDragging()) return;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore if not captured
      }

      const decision = gestureRef.current.endDrag();
      const active = curlEngineRef.current.getActiveTurn();
      if (!decision || !active) {
        clearTurnState();
        return;
      }

      if (decision.action === 'commit') {
        commitTurn(active.mapping, active.t);
      } else {
        cancelTurnAnimated(active.t);
      }
    };

    const isTurning = activeMapping !== null;
    const displayLeftPage = activeMapping
      ? activeMapping.underLeftPage
      : spread.leftPage;
    const displayRightPage = activeMapping
      ? activeMapping.underRightPage
      : spread.rightPage;

    return (
      <div
        ref={bookRootRef}
        className={`native-desktop-book ${paperMode === 'printed' ? 'is-printed' : 'is-faithful'} ${isTurning ? 'is-turning' : ''}`}
        style={{
          width: `${dimensions.spreadWidth}px`,
          height: `${dimensions.spreadHeight}px`,
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUpOrCancel}
        onPointerCancel={handlePointerUpOrCancel}
        onDragStart={(e) => e.preventDefault()}
        role="region"
        aria-label="Two-page book spread"
      >
        {/* Restrained physical ambient & contact shadows */}
        <div className="native-book-shadow-ambient" aria-hidden="true" />
        <div className="native-book-shadow-contact" aria-hidden="true" />

        <div className="native-book-spread-frame">
          <PageSurface
            pdfDoc={pdfDoc}
            renderer={renderer}
            pageNum={displayLeftPage}
            width={dimensions.pageWidth}
            height={dimensions.pageHeight}
            dpr={dimensions.renderScale}
            paperMode={paperMode}
            side="left"
            isTurning={isTurning}
          />

          <PageSurface
            pdfDoc={pdfDoc}
            renderer={renderer}
            pageNum={displayRightPage}
            width={dimensions.pageWidth}
            height={dimensions.pageHeight}
            dpr={dimensions.renderScale}
            paperMode={paperMode}
            side="right"
            isTurning={isTurning}
          />

          {/* Dynamic gutter shading under lifted sheet */}
          {isTurning && (
            <div
              className={`native-turn-gutter-shade ${activeMapping.dir}`}
              aria-hidden="true"
            />
          )}

          {activeMapping && (
            <PageCurlOverlay
              mapping={activeMapping}
              renderer={renderer}
              pageWidth={dimensions.pageWidth}
              pageHeight={dimensions.pageHeight}
              dpr={dimensions.renderScale}
              paperMode={paperMode}
              onControllerReady={handleControllerReady}
            />
          )}

          <BookSpine paperMode={paperMode} />

          {/* Outer margin drag/tap zones (pointerdown handles both drag & tap) */}
          {canGoPrev && (
            <div
              className="native-edge-zone prev"
              role="button"
              tabIndex={-1}
              aria-label="Previous spread"
              title="Drag or click for previous spread"
            />
          )}
          {canGoNext && (
            <div
              className="native-edge-zone next"
              role="button"
              tabIndex={-1}
              aria-label="Next spread"
              title="Drag or click for next spread"
            />
          )}
        </div>

        <BrassLoupe
          enabled={loupeEnabled}
          isTurning={isTurning}
          renderer={renderer}
          leftPage={spread.leftPage}
          rightPage={spread.rightPage}
          pageWidth={dimensions.pageWidth}
          pageHeight={dimensions.pageHeight}
          spreadWidth={dimensions.spreadWidth}
          spreadHeight={dimensions.spreadHeight}
          dpr={dimensions.renderScale}
          paperMode={paperMode}
        />
      </div>
    );
  }
);
