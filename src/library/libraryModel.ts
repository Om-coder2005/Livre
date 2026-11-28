import { LivreBook, BookProgress } from '../persistence/types';

export type LibrarySortBy = 'recent' | 'title' | 'progress';
export type LibraryFilterStatus = 'all' | 'reading' | 'unread' | 'finished';
export type LibraryViewMode = 'shelves' | 'grid' | 'list';

export interface BookReadingStatus {
  lastPage: number;
  percent: number;
  isInProgress: boolean;
  isFinished: boolean;
  lastReadAt: number | null;
}

/**
 * Computes deterministic reading status from actual IndexedDB BookProgress.
 * Never classifies a book as finished unless lastPage >= book.pageCount.
 */
export function getBookReadingStatus(
  book: LivreBook,
  progress?: BookProgress
): BookReadingStatus {
  const rawLastPage = progress?.lastPage ?? 0;
  const lastPage =
    book.pageCount > 0 ? Math.max(0, Math.min(book.pageCount, rawLastPage)) : 0;
  const percent =
    book.pageCount > 0 && lastPage > 0
      ? Math.min(100, Math.round((lastPage / book.pageCount) * 100))
      : 0;
  const isFinished = book.pageCount > 0 && lastPage >= book.pageCount;
  const isInProgress = lastPage > 0 && !isFinished;

  return {
    lastPage,
    percent,
    isInProgress,
    isFinished,
    lastReadAt: progress?.timestamp ?? null,
  };
}

export function categorizeLibraryBooks(
  books: LivreBook[],
  progressMap: Record<string, BookProgress>
): {
  continueReading: LivreBook[];
  recentlyAdded: LivreBook[];
  finishedVolumes: LivreBook[];
} {
  const continueReading = books
    .filter((b) => getBookReadingStatus(b, progressMap[b.id]).isInProgress)
    .sort(
      (a, b) =>
        (progressMap[b.id]?.timestamp ?? 0) - (progressMap[a.id]?.timestamp ?? 0)
    );

  const recentlyAdded = [...books].sort((a, b) => b.createdAt - a.createdAt);

  const finishedVolumes = books
    .filter((b) => getBookReadingStatus(b, progressMap[b.id]).isFinished)
    .sort(
      (a, b) =>
        (progressMap[b.id]?.timestamp ?? b.updatedAt) -
        (progressMap[a.id]?.timestamp ?? a.updatedAt)
    );

  return { continueReading, recentlyAdded, finishedVolumes };
}

/**
 * Shows the separate Recently Added shelf only when the collection is large
 * enough (>= 5 books) for a distinct chronological shelf to add value.
 */
export function shouldShowRecentlyAddedShelf(books: LivreBook[]): boolean {
  return books.length >= 5;
}

export function filterAndSortBooks(
  books: LivreBook[],
  progressMap: Record<string, BookProgress>,
  options: {
    query: string;
    sortBy: LibrarySortBy;
    filterStatus: LibraryFilterStatus;
  }
): LivreBook[] {
  const q = options.query.trim().toLowerCase();

  const filtered = books.filter((b) => {
    if (q) {
      const matchTitle = b.title.toLowerCase().includes(q);
      const matchAuthor = b.author?.toLowerCase().includes(q) ?? false;
      if (!matchTitle && !matchAuthor) return false;
    }

    if (options.filterStatus !== 'all') {
      const status = getBookReadingStatus(b, progressMap[b.id]);
      if (options.filterStatus === 'reading' && !status.isInProgress) return false;
      if (options.filterStatus === 'finished' && !status.isFinished) return false;
      if (
        options.filterStatus === 'unread' &&
        (status.isInProgress || status.isFinished)
      ) {
        return false;
      }
    }

    return true;
  });

  return filtered.sort((a, b) => {
    if (options.sortBy === 'title') {
      return a.title.localeCompare(b.title);
    }
    if (options.sortBy === 'progress') {
      const pA = getBookReadingStatus(a, progressMap[a.id]).percent;
      const pB = getBookReadingStatus(b, progressMap[b.id]).percent;
      if (pB !== pA) return pB - pA;
      return b.createdAt - a.createdAt;
    }
    return b.createdAt - a.createdAt;
  });
}

export function formatShortDate(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date(timestamp));
  } catch {
    return '';
  }
}
