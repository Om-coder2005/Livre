import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BookLayoutEngine } from '../src/reader/engine/BookLayoutEngine';
import { PageCurlEngine } from '../src/reader/engine/PageCurlEngine';
import { findActiveTocItem, TocItem } from '../src/reader/tocService';
import { DocumentSearchService } from '../src/reader/searchService';

test('Phase 3 Integration - TOC odd/even page jumps resolve exact currentPage and spread', () => {
  const totalPages = 10;
  const toc: TocItem[] = [
    { id: 'c1', title: 'Cover', pageNum: 1 },
    { id: 'c2', title: 'Chapter 1 (Even)', pageNum: 2 },
    { id: 'c3', title: 'Chapter 2 (Odd)', pageNum: 5 },
  ];

  // Jump to even page 2 -> spread 1 [2, 3]
  const spreadEven = BookLayoutEngine.getSpreadIndexForPage(2, totalPages, 'desktop-spread');
  assert.equal(spreadEven, 1);
  assert.equal(findActiveTocItem(toc, 2)?.id, 'c2');

  // Jump to odd page 5 -> spread 2 [4, 5], active TOC is c3
  const spreadOdd = BookLayoutEngine.getSpreadIndexForPage(5, totalPages, 'desktop-spread');
  assert.equal(spreadOdd, 2);
  assert.deepEqual(BookLayoutEngine.getSpread(spreadOdd, totalPages, 'desktop-spread'), {
    spreadIndex: 2,
    mode: 'desktop-spread',
    leftPage: 4,
    rightPage: 5,
  });
  assert.equal(findActiveTocItem(toc, 5)?.id, 'c3');
});

test('Phase 3 Integration - Rapid sequential turns stop cleanly at last spread boundary', () => {
  const totalPages = 4; // Spreads: 0:[null,1], 1:[2,3], 2:[4,null]
  const engine = new PageCurlEngine();

  const t1 = engine.startTurn('next', 0, totalPages, 0);
  assert.ok(t1);
  assert.equal(t1.mapping.toSpread.spreadIndex, 1);

  const t2 = engine.startTurn('next', 1, totalPages, 0);
  assert.ok(t2);
  assert.equal(t2.mapping.toSpread.spreadIndex, 2);

  // Attempting a third turn past the last spread returns null (no wrapping)
  const t3 = engine.startTurn('next', 2, totalPages, 0);
  assert.equal(t3, null);
  engine.clearTurn();
});

test('Phase 3 Integration - Search service indexes complete PDF and preserves exact pageNum', async () => {
  const pagesText: Record<number, string> = {
    1: 'Title Page',
    2: 'Introduction to botany',
    3: 'Oak and Maple specimens',
    4: 'Conclusion and index',
  };
  const mockPdf: any = {
    numPages: 4,
    getPage: async (n: number) => ({
      getTextContent: async () => ({ items: [{ str: pagesText[n] || '' }] }),
    }),
  };

  const search = new DocumentSearchService(mockPdf);
  const res = await search.search('specimens');
  assert.equal(res.hasExtractableText, true);
  assert.equal(res.totalMatches, 1);
  assert.equal(res.matches[0].pageNum, 3);

  // Page 3 maps to spread 1 [2, 3] on desktop and spread 2 [null, 3] on mobile
  assert.equal(BookLayoutEngine.getSpreadIndexForPage(3, 4, 'desktop-spread'), 1);
  assert.equal(BookLayoutEngine.getSpreadIndexForPage(3, 4, 'mobile-single'), 2);
});

test('Phase 3 Integration - Progress never stores page 0 on opening [Blank, 1] spread', () => {
  const spread0 = BookLayoutEngine.getSpread(0, 8, 'desktop-spread');
  assert.equal(spread0.leftPage, null);
  assert.equal(spread0.rightPage, 1);

  const prevFromSpread1 = BookLayoutEngine.getPrevPageTarget(2, 8, 'desktop-spread');
  assert.equal(prevFromSpread1, 1);
  assert.equal(BookLayoutEngine.clampPage(0, 8), 1);
});
