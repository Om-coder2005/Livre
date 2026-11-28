import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  categorizeLibraryBooks,
  filterAndSortBooks,
  getBookReadingStatus,
  shouldShowRecentlyAddedShelf,
} from '../src/library/libraryModel';
import { LivreBook, BookProgress } from '../src/persistence/types';

function makeBook(id: string, title: string, pageCount: number, createdAt: number, author?: string): LivreBook {
  return {
    id,
    title,
    author,
    pageCount,
    fileBlob: new Blob(['%PDF-1.4']),
    createdAt,
    updatedAt: createdAt,
  };
}

test('libraryModel - reading status and finished classification use actual pageCount', () => {
  const b = makeBook('1', 'Test Book', 10, 1000);

  assert.equal(getBookReadingStatus(b, undefined).isInProgress, false);
  assert.equal(getBookReadingStatus(b, undefined).isFinished, false);

  const inProg = getBookReadingStatus(b, { bookId: '1', lastPage: 5, timestamp: 2000 });
  assert.equal(inProg.isInProgress, true);
  assert.equal(inProg.isFinished, false);
  assert.equal(inProg.percent, 50);

  const finished = getBookReadingStatus(b, { bookId: '1', lastPage: 10, timestamp: 3000 });
  assert.equal(finished.isInProgress, false);
  assert.equal(finished.isFinished, true);
  assert.equal(finished.percent, 100);
});

test('libraryModel - categorizeLibraryBooks orders Continue Reading, Recently Added, and Finished', () => {
  const b1 = makeBook('1', 'Alpha', 10, 100);
  const b2 = makeBook('2', 'Beta', 10, 300);
  const b3 = makeBook('3', 'Gamma', 10, 200);

  const progressMap: Record<string, BookProgress> = {
    '1': { bookId: '1', lastPage: 4, timestamp: 500 },
    '2': { bookId: '2', lastPage: 2, timestamp: 900 },
    '3': { bookId: '3', lastPage: 10, timestamp: 800 },
  };

  const { continueReading, recentlyAdded, finishedVolumes } = categorizeLibraryBooks(
    [b1, b2, b3],
    progressMap
  );

  assert.deepEqual(continueReading.map((b) => b.id), ['2', '1']);
  assert.deepEqual(recentlyAdded.map((b) => b.id), ['2', '3', '1']);
  assert.deepEqual(finishedVolumes.map((b) => b.id), ['3']);
});

test('libraryModel - filterAndSortBooks handles search, status filter, and sort modes', () => {
  const b1 = makeBook('1', 'Botany', 10, 100, 'Linnaeus');
  const b2 = makeBook('2', 'Architecture', 10, 300, 'Vitruvius');
  const b3 = makeBook('3', 'Garden', 10, 200);

  const progressMap: Record<string, BookProgress> = {
    '1': { bookId: '1', lastPage: 8, timestamp: 500 },
    '3': { bookId: '3', lastPage: 10, timestamp: 600 },
  };

  // Search by author
  const byAuthor = filterAndSortBooks([b1, b2, b3], progressMap, {
    query: 'linnaeus',
    sortBy: 'recent',
    filterStatus: 'all',
  });
  assert.deepEqual(byAuthor.map((b) => b.id), ['1']);

  // Sort by title
  const byTitle = filterAndSortBooks([b1, b2, b3], progressMap, {
    query: '',
    sortBy: 'title',
    filterStatus: 'all',
  });
  assert.deepEqual(byTitle.map((b) => b.id), ['2', '1', '3']);

  // Filter unread
  const unread = filterAndSortBooks([b1, b2, b3], progressMap, {
    query: '',
    sortBy: 'recent',
    filterStatus: 'unread',
  });
  assert.deepEqual(unread.map((b) => b.id), ['2']);

  // Sort by progress
  const byProgress = filterAndSortBooks([b1, b2, b3], progressMap, {
    query: '',
    sortBy: 'progress',
    filterStatus: 'all',
  });
  assert.deepEqual(byProgress.map((b) => b.id), ['3', '1', '2']);
});

test('libraryModel - shouldShowRecentlyAddedShelf avoids redundant shelf for small collections', () => {
  const four = [1, 2, 3, 4].map((i) => makeBook(String(i), `Book ${i}`, 5, i * 100));
  const five = [...four, makeBook('5', 'Book 5', 5, 500)];
  assert.equal(shouldShowRecentlyAddedShelf(four), false);
  assert.equal(shouldShowRecentlyAddedShelf(five), true);
});
