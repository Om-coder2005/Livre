export type PresentationMode = 'desktop-spread' | 'mobile-single';

export interface BookSpread {
  spreadIndex: number;
  mode: PresentationMode;
  leftPage: number | null;
  rightPage: number | null;
}

export interface ViewportConstraints {
  containerWidth: number;
  containerHeight: number;
  pageAspectRatio: number; // width / height of a single PDF page (default ~0.707)
  zoom?: number;
  dpr?: number;
  minReadablePageWidth?: number;
}

export interface BookDimensions {
  mode: PresentationMode;
  pageWidth: number;
  pageHeight: number;
  spreadWidth: number;
  spreadHeight: number;
  spineWidth: number;
  renderScale: number;
}

const DEFAULT_MIN_READABLE_PAGE_WIDTH = 400;
const DESKTOP_MIN_CONTAINER_WIDTH = 680;

/**
 * Pure, DOM-independent layout and pagination engine for Livre's book reader.
 *
 * Implements traditional physical book pagination:
 * - Opening spread (index 0): [null, 1]
 * - Subsequent spreads: [2, 3], [4, 5], [6, 7], ...
 * - Spread index for 1-based page N: Math.floor(N / 2)
 */
export class BookLayoutEngine {
  /**
   * Clamps a 1-based page number within [1, Math.max(1, totalPages)].
   */
  public static clampPage(pageNum: number, totalPages: number): number {
    if (totalPages <= 0) return 1;
    if (!Number.isFinite(pageNum)) return 1;
    return Math.max(1, Math.min(totalPages, Math.floor(pageNum)));
  }

  /**
   * Determines whether the available container space supports a two-page
   * spread or should adapt to a single-page presentation.
   */
  public static selectPresentationMode(constraints: ViewportConstraints): PresentationMode {
    const {
      containerWidth,
      containerHeight,
      pageAspectRatio,
      minReadablePageWidth = DEFAULT_MIN_READABLE_PAGE_WIDTH,
    } = constraints;

    if (containerWidth < DESKTOP_MIN_CONTAINER_WIDTH) {
      return 'mobile-single';
    }

    const safeRatio = pageAspectRatio > 0 ? pageAspectRatio : 0.707;
    const horizontalPadding = 80; // Stage margins + subtle gutter allowance
    const verticalPadding = 52;   // Stage top/bottom breathing room + caption

    const availW = Math.max(200, containerWidth - horizontalPadding);
    const availH = Math.max(200, containerHeight - verticalPadding);

    // Maximum width each page can take in a 2-page spread given height & width limits
    const maxPageWByWidth = availW / 2;
    const maxPageWByHeight = availH * safeRatio;
    const effectivePageW = Math.min(maxPageWByWidth, maxPageWByHeight);

    return effectivePageW >= minReadablePageWidth ? 'desktop-spread' : 'mobile-single';
  }

  /**
   * Calculates exact CSS page & spread dimensions and pixel render scale
   * for the current container and presentation mode.
   */
  public static calculateDimensions(constraints: ViewportConstraints): BookDimensions {
    const mode = this.selectPresentationMode(constraints);
    const safeRatio = constraints.pageAspectRatio > 0 ? constraints.pageAspectRatio : 0.707;
    const zoom = Math.max(0.6, Math.min(2.5, constraints.zoom ?? 1));
    const dpr = Math.max(1, Math.min(2, constraints.dpr ?? 1));

    if (mode === 'desktop-spread') {
      const horizMargin = Math.min(112, Math.max(48, constraints.containerWidth * 0.06));
      const vertMargin = 48;
      const maxSpreadW = Math.min(1320, Math.max(320, constraints.containerWidth - horizMargin));
      const maxSpreadH = Math.max(240, constraints.containerHeight - vertMargin);

      // Two pages side by side: spread aspect ratio = 2 * safeRatio
      const spreadAspect = safeRatio * 2;
      let spreadW = Math.min(maxSpreadW, maxSpreadH * spreadAspect);
      let spreadH = spreadW / spreadAspect;

      if (spreadH > maxSpreadH) {
        spreadH = maxSpreadH;
        spreadW = spreadH * spreadAspect;
      }

      const pageWidth = Math.round((spreadW / 2) * zoom);
      const pageHeight = Math.round(spreadH * zoom);

      return {
        mode,
        pageWidth,
        pageHeight,
        spreadWidth: pageWidth * 2,
        spreadHeight: pageHeight,
        spineWidth: 2,
        renderScale: dpr,
      };
    }

    // Mobile / single-page adaptive sizing
    const horizMargin = constraints.containerWidth <= 480 ? 24 : 48;
    const vertMargin = 44;
    const maxPageW = Math.max(200, constraints.containerWidth - horizMargin);
    const maxPageH = Math.max(240, constraints.containerHeight - vertMargin);

    let pageW = Math.min(maxPageW, maxPageH * safeRatio);
    let pageH = pageW / safeRatio;

    if (pageH > maxPageH) {
      pageH = maxPageH;
      pageW = pageH * safeRatio;
    }

    const pageWidth = Math.round(pageW * zoom);
    const pageHeight = Math.round(pageH * zoom);

    return {
      mode,
      pageWidth,
      pageHeight,
      spreadWidth: pageWidth,
      spreadHeight: pageHeight,
      spineWidth: 0,
      renderScale: dpr,
    };
  }

  /**
   * Returns total number of spreads for the given page count and mode.
   */
  public static getTotalSpreads(totalPages: number, mode: PresentationMode): number {
    if (totalPages <= 0) return 0;
    if (mode === 'mobile-single') {
      return totalPages;
    }
    // Traditional physical book: [null, 1], [2, 3], [4, 5], ...
    return Math.floor(totalPages / 2) + 1;
  }

  /**
   * Maps a 1-based PDF page number to its 0-based spread index.
   */
  public static getSpreadIndexForPage(
    pageNum: number,
    totalPages: number,
    mode: PresentationMode
  ): number {
    if (totalPages <= 0) return 0;
    const clamped = this.clampPage(pageNum, totalPages);
    if (mode === 'mobile-single') {
      return clamped - 1;
    }
    return Math.floor(clamped / 2);
  }

  /**
   * Resolves the left and right 1-based page numbers for a given spreadIndex.
   * Opening spread (0) in desktop mode has leftPage = null, rightPage = 1.
   */
  public static getSpread(
    spreadIndex: number,
    totalPages: number,
    mode: PresentationMode
  ): BookSpread {
    if (totalPages <= 0) {
      return { spreadIndex: 0, mode, leftPage: null, rightPage: null };
    }

    const totalSpreads = this.getTotalSpreads(totalPages, mode);
    const clampedIndex = Math.max(0, Math.min(totalSpreads - 1, Math.floor(spreadIndex)));

    if (mode === 'mobile-single') {
      return {
        spreadIndex: clampedIndex,
        mode,
        leftPage: null,
        rightPage: clampedIndex + 1,
      };
    }

    if (clampedIndex === 0) {
      return {
        spreadIndex: 0,
        mode,
        leftPage: null,
        rightPage: 1,
      };
    }

    const leftPage = clampedIndex * 2;
    const rightPage = leftPage + 1 <= totalPages ? leftPage + 1 : null;
    return {
      spreadIndex: clampedIndex,
      mode,
      leftPage,
      rightPage,
    };
  }

  /**
   * Returns the canonical 1-based target page when navigating forward,
   * or null if already on the last spread/page.
   */
  public static getNextPageTarget(
    currentPage: number,
    totalPages: number,
    mode: PresentationMode
  ): number | null {
    if (totalPages <= 0) return null;
    const clamped = this.clampPage(currentPage, totalPages);

    if (mode === 'mobile-single') {
      return clamped < totalPages ? clamped + 1 : null;
    }

    const currentSpread = this.getSpreadIndexForPage(clamped, totalPages, mode);
    const totalSpreads = this.getTotalSpreads(totalPages, mode);
    if (currentSpread >= totalSpreads - 1) return null;

    const nextSpread = this.getSpread(currentSpread + 1, totalPages, mode);
    return nextSpread.leftPage ?? nextSpread.rightPage;
  }

  /**
   * Returns the canonical 1-based target page when navigating backward,
   * or null if already on the first spread/page.
   * Note: Returning to spread 0 yields page 1 (never 0 / blank).
   */
  public static getPrevPageTarget(
    currentPage: number,
    totalPages: number,
    mode: PresentationMode
  ): number | null {
    if (totalPages <= 0) return null;
    const clamped = this.clampPage(currentPage, totalPages);

    if (mode === 'mobile-single') {
      return clamped > 1 ? clamped - 1 : null;
    }

    const currentSpread = this.getSpreadIndexForPage(clamped, totalPages, mode);
    if (currentSpread <= 0) return null;

    const prevSpread = this.getSpread(currentSpread - 1, totalPages, mode);
    // On spread 0, leftPage is null and rightPage is 1 -> return 1
    return prevSpread.leftPage ?? prevSpread.rightPage;
  }

  /**
   * Computes prioritized page lists for cache prefetching:
   * 1. Currently visible pages
   * 2. Next spread pages
   * 3. Previous spread pages
   * 4. Nearby pages (radius 2)
   */
  public static getAdjacentPages(
    currentPage: number,
    totalPages: number,
    mode: PresentationMode
  ): { visible: number[]; next: number[]; prev: number[]; nearby: number[] } {
    if (totalPages <= 0) {
      return { visible: [], next: [], prev: [], nearby: [] };
    }

    const spreadIdx = this.getSpreadIndexForPage(currentPage, totalPages, mode);
    const totalSpreads = this.getTotalSpreads(totalPages, mode);
    const collect = (s: BookSpread) =>
      [s.leftPage, s.rightPage].filter((p): p is number => p !== null);

    const visible = collect(this.getSpread(spreadIdx, totalPages, mode));
    const next = spreadIdx + 1 < totalSpreads ? collect(this.getSpread(spreadIdx + 1, totalPages, mode)) : [];
    const prev = spreadIdx - 1 >= 0 ? collect(this.getSpread(spreadIdx - 1, totalPages, mode)) : [];

    const seen = new Set<number>([...visible, ...next, ...prev]);
    const nearby: number[] = [];

    for (const offset of [2, -2]) {
      const targetIdx = spreadIdx + offset;
      if (targetIdx >= 0 && targetIdx < totalSpreads) {
        for (const p of collect(this.getSpread(targetIdx, totalPages, mode))) {
          if (!seen.has(p)) {
            seen.add(p);
            nearby.push(p);
          }
        }
      }
    }

    return { visible, next, prev, nearby };
  }
}
