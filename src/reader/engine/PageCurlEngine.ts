import { BookLayoutEngine, BookSpread } from './BookLayoutEngine';
import { CurlGeometry, CurlFrameState, TurnDirection } from './CurlGeometry';

export interface CurlSheetMapping {
  dir: TurnDirection;
  fromSpread: BookSpread;
  toSpread: BookSpread;
  underLeftPage: number | null;
  underRightPage: number | null;
  turningFrontPage: number | null;
  turningBackPage: number | null;
}

export interface ActiveTurnState {
  mapping: CurlSheetMapping;
  t: number;
}

/**
 * Owns active curl state and exact front/back/underneath PDF page mappings
 * for traditional physical book spreads.
 */
export class PageCurlEngine {
  private activeTurn: ActiveTurnState | null = null;
  private frameBuffer: CurlFrameState = CurlGeometry.createFrameBuffer();

  /**
   * Computes exact front, back, and underneath page numbers for a spread turn:
   * - Opening [Blank, 1] -> [2, 3]: front = 1, back = 2, underLeft = null, underRight = 3
   * - Spread [2, 3] -> [4, 5]: front = 3, back = 4, underLeft = 2, underRight = 5
   * - Backward [4, 5] -> [2, 3]: front = 4, back = 3, underLeft = 2, underRight = 5
   * - Backward [2, 3] -> [Blank, 1]: front = 2, back = 1, underLeft = null, underRight = 3
   */
  public static resolveSheetMapping(
    dir: TurnDirection,
    fromSpreadIndex: number,
    totalPages: number
  ): CurlSheetMapping | null {
    const totalSpreads = BookLayoutEngine.getTotalSpreads(totalPages, 'desktop-spread');
    if (totalSpreads <= 1) return null;

    const toSpreadIndex =
      dir === 'next' ? fromSpreadIndex + 1 : fromSpreadIndex - 1;

    if (toSpreadIndex < 0 || toSpreadIndex >= totalSpreads) {
      return null;
    }

    const fromSpread = BookLayoutEngine.getSpread(
      fromSpreadIndex,
      totalPages,
      'desktop-spread'
    );
    const toSpread = BookLayoutEngine.getSpread(
      toSpreadIndex,
      totalPages,
      'desktop-spread'
    );

    if (dir === 'next') {
      return {
        dir,
        fromSpread,
        toSpread,
        underLeftPage: fromSpread.leftPage,
        underRightPage: toSpread.rightPage,
        turningFrontPage: fromSpread.rightPage,
        turningBackPage: toSpread.leftPage,
      };
    }

    return {
      dir,
      fromSpread,
      toSpread,
      underLeftPage: toSpread.leftPage,
      underRightPage: fromSpread.rightPage,
      turningFrontPage: fromSpread.leftPage,
      turningBackPage: toSpread.rightPage,
    };
  }

  public getActiveTurn(): ActiveTurnState | null {
    return this.activeTurn;
  }

  public startTurn(
    dir: TurnDirection,
    fromSpreadIndex: number,
    totalPages: number,
    initialT: number = 0
  ): ActiveTurnState | null {
    const mapping = PageCurlEngine.resolveSheetMapping(
      dir,
      fromSpreadIndex,
      totalPages
    );
    if (!mapping) return null;

    this.activeTurn = {
      mapping,
      t: CurlGeometry.clampProgress(initialT),
    };
    return this.activeTurn;
  }

  public updateProgress(t: number): CurlFrameState | null {
    if (!this.activeTurn) return null;
    const clamped = CurlGeometry.clampProgress(t);
    this.activeTurn.t = clamped;
    return CurlGeometry.computeFrameInto(this.activeTurn.mapping.dir, clamped, this.frameBuffer);
  }

  public clearTurn(): void {
    this.activeTurn = null;
  }
}
