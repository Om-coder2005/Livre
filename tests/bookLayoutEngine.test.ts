import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BookLayoutEngine } from '../src/reader/engine/BookLayoutEngine';

test('BookLayoutEngine - traditional physical book pagination [null, 1], [2, 3], [4, 5], [6, 7]', () => {
  const totalPages = 7;

  assert.equal(BookLayoutEngine.getTotalSpreads(totalPages, 'desktop-spread'), 4);

  // Opening spread: [null, 1]
  assert.deepEqual(BookLayoutEngine.getSpread(0, totalPages, 'desktop-spread'), {
    spreadIndex: 0,
    mode: 'desktop-spread',
    leftPage: null,
    rightPage: 1,
  });

  // Subsequent spreads: [2, 3], [4, 5], [6, 7]
  assert.deepEqual(BookLayoutEngine.getSpread(1, totalPages, 'desktop-spread'), {
    spreadIndex: 1,
    mode: 'desktop-spread',
    leftPage: 2,
    rightPage: 3,
  });
  assert.deepEqual(BookLayoutEngine.getSpread(2, totalPages, 'desktop-spread'), {
    spreadIndex: 2,
    mode: 'desktop-spread',
    leftPage: 4,
    rightPage: 5,
  });
  assert.deepEqual(BookLayoutEngine.getSpread(3, totalPages, 'desktop-spread'), {
    spreadIndex: 3,
    mode: 'desktop-spread',
    leftPage: 6,
    rightPage: 7,
  });

  // Confirmed formula: spreadIndex = Math.floor(currentPage / 2)
  assert.equal(BookLayoutEngine.getSpreadIndexForPage(1, totalPages, 'desktop-spread'), 0);
  assert.equal(BookLayoutEngine.getSpreadIndexForPage(2, totalPages, 'desktop-spread'), 1);
  assert.equal(BookLayoutEngine.getSpreadIndexForPage(3, totalPages, 'desktop-spread'), 1);
  assert.equal(BookLayoutEngine.getSpreadIndexForPage(4, totalPages, 'desktop-spread'), 2);
  assert.equal(BookLayoutEngine.getSpreadIndexForPage(5, totalPages, 'desktop-spread'), 2);
  assert.equal(BookLayoutEngine.getSpreadIndexForPage(6, totalPages, 'desktop-spread'), 3);
  assert.equal(BookLayoutEngine.getSpreadIndexForPage(7, totalPages, 'desktop-spread'), 3);
});

test('BookLayoutEngine - confirmed desktop navigation targets and boundaries', () => {
  const totalPages = 7;

  // Next: 1 -> 2 -> 4 -> 6 -> null
  assert.equal(BookLayoutEngine.getNextPageTarget(1, totalPages, 'desktop-spread'), 2);
  assert.equal(BookLayoutEngine.getNextPageTarget(2, totalPages, 'desktop-spread'), 4);
  assert.equal(BookLayoutEngine.getNextPageTarget(3, totalPages, 'desktop-spread'), 4);
  assert.equal(BookLayoutEngine.getNextPageTarget(4, totalPages, 'desktop-spread'), 6);
  assert.equal(BookLayoutEngine.getNextPageTarget(6, totalPages, 'desktop-spread'), null);
  assert.equal(BookLayoutEngine.getNextPageTarget(7, totalPages, 'desktop-spread'), null);

  // Prev: 6 -> 4 -> 2 -> 1 -> null (never 0)
  assert.equal(BookLayoutEngine.getPrevPageTarget(7, totalPages, 'desktop-spread'), 4);
  assert.equal(BookLayoutEngine.getPrevPageTarget(6, totalPages, 'desktop-spread'), 4);
  assert.equal(BookLayoutEngine.getPrevPageTarget(4, totalPages, 'desktop-spread'), 2);
  assert.equal(BookLayoutEngine.getPrevPageTarget(3, totalPages, 'desktop-spread'), 1);
  assert.equal(BookLayoutEngine.getPrevPageTarget(2, totalPages, 'desktop-spread'), 1);
  assert.equal(BookLayoutEngine.getPrevPageTarget(1, totalPages, 'desktop-spread'), null);
});

test('BookLayoutEngine - single-page document (1 page)', () => {
  assert.equal(BookLayoutEngine.getTotalSpreads(1, 'desktop-spread'), 1);
  assert.deepEqual(BookLayoutEngine.getSpread(0, 1, 'desktop-spread'), {
    spreadIndex: 0,
    mode: 'desktop-spread',
    leftPage: null,
    rightPage: 1,
  });
  assert.equal(BookLayoutEngine.getNextPageTarget(1, 1, 'desktop-spread'), null);
  assert.equal(BookLayoutEngine.getPrevPageTarget(1, 1, 'desktop-spread'), null);

  assert.equal(BookLayoutEngine.getTotalSpreads(1, 'mobile-single'), 1);
  assert.equal(BookLayoutEngine.getNextPageTarget(1, 1, 'mobile-single'), null);
  assert.equal(BookLayoutEngine.getPrevPageTarget(1, 1, 'mobile-single'), null);
});

test('BookLayoutEngine - even page counts leave trailing rightPage null', () => {
  // 4 pages: [null, 1], [2, 3], [4, null]
  assert.equal(BookLayoutEngine.getTotalSpreads(4, 'desktop-spread'), 3);
  assert.deepEqual(BookLayoutEngine.getSpread(2, 4, 'desktop-spread'), {
    spreadIndex: 2,
    mode: 'desktop-spread',
    leftPage: 4,
    rightPage: null,
  });
  assert.equal(BookLayoutEngine.getNextPageTarget(4, 4, 'desktop-spread'), null);
  assert.equal(BookLayoutEngine.getPrevPageTarget(4, 4, 'desktop-spread'), 2);
});

test('BookLayoutEngine - direct page jumps and layout switching preserve canonical currentPage', () => {
  const totalPages = 12;
  const canonicalPage = 5;

  // Direct jump to page 5 in desktop shows spread [4, 5]
  const desktopSpreadIdx = BookLayoutEngine.getSpreadIndexForPage(canonicalPage, totalPages, 'desktop-spread');
  assert.equal(desktopSpreadIdx, 2);
  const desktopSpread = BookLayoutEngine.getSpread(desktopSpreadIdx, totalPages, 'desktop-spread');
  assert.equal(desktopSpread.leftPage, 4);
  assert.equal(desktopSpread.rightPage, 5);

  // Switching to mobile keeps canonicalPage = 5 and resolves spread 4 ([null, 5])
  const mobileSpreadIdx = BookLayoutEngine.getSpreadIndexForPage(canonicalPage, totalPages, 'mobile-single');
  assert.equal(mobileSpreadIdx, 4);
  const mobileSpread = BookLayoutEngine.getSpread(mobileSpreadIdx, totalPages, 'mobile-single');
  assert.equal(mobileSpread.rightPage, 5);
});

test('BookLayoutEngine - adaptive presentation selection across desktop, tablet, and mobile', () => {
  // Desktop 1440x900 -> two-page spread
  assert.equal(
    BookLayoutEngine.selectPresentationMode({
      containerWidth: 1440,
      containerHeight: 804,
      pageAspectRatio: 0.707,
    }),
    'desktop-spread'
  );

  // Tablet landscape 1024x672 -> two-page spread
  assert.equal(
    BookLayoutEngine.selectPresentationMode({
      containerWidth: 1024,
      containerHeight: 672,
      pageAspectRatio: 0.707,
    }),
    'desktop-spread'
  );

  // Narrow tablet / split screen 660x900 -> adapts to single page
  assert.equal(
    BookLayoutEngine.selectPresentationMode({
      containerWidth: 660,
      containerHeight: 900,
      pageAspectRatio: 0.707,
    }),
    'mobile-single'
  );

  // Mobile 390x748 -> single page
  assert.equal(
    BookLayoutEngine.selectPresentationMode({
      containerWidth: 390,
      containerHeight: 748,
      pageAspectRatio: 0.707,
    }),
    'mobile-single'
  );
});

test('BookLayoutEngine - adjacent page priority ordering for cache prefetch', () => {
  // On spread 1 ([2, 3]) of an 8-page book
  const adj = BookLayoutEngine.getAdjacentPages(3, 8, 'desktop-spread');
  assert.deepEqual(adj.visible, [2, 3]);
  assert.deepEqual(adj.next, [4, 5]);
  assert.deepEqual(adj.prev, [1]);
  assert.deepEqual(adj.nearby, [6, 7]);
});
