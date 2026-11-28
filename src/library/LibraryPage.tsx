import React, { useEffect, useState, useRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import * as pdfjsLib from 'pdfjs-dist';
import {
  initDB,
  getAllBooks,
  addBook,
  updateBook,
  deleteBook,
  purgeCorruptedBooks,
  getAllProgressMap,
} from '../persistence/indexedDB';
import { LivreBook, BookProgress } from '../persistence/types';
import UploadForm from './UploadForm';
import { BookshelfRow } from './BookshelfRow';
import { BookshelfVolume } from './BookshelfVolume';
import {
  categorizeLibraryBooks,
  filterAndSortBooks,
  formatShortDate,
  getBookReadingStatus,
  shouldShowRecentlyAddedShelf,
  LibraryFilterStatus,
  LibrarySortBy,
  LibraryViewMode,
} from './libraryModel';
import { IconBooks, IconClose, IconWarning } from '../icons/Icons';
import { initPdfWorker } from '../pdf/pdfWorkerInit';
import '../styles/library.css';

initPdfWorker();

const LibraryPage: React.FC = () => {
  const [books, setBooks] = useState<LivreBook[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, BookProgress>>({});
  const [dbReady, setDbReady] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [thumbnailNotice, setThumbnailNotice] = useState<string | null>(null);

  // Search, sort, filter & view state
  const [filterQuery, setFilterQuery] = useState('');
  const [sortBy, setSortBy] = useState<LibrarySortBy>('recent');
  const [filterStatus, setFilterStatus] = useState<LibraryFilterStatus>('all');
  const [viewMode, setViewMode] = useState<LibraryViewMode>('shelves');
  const [uploadExpanded, setUploadExpanded] = useState(false);

  // Modals & cover generation tracking
  const [bookToDelete, setBookToDelete] = useState<LivreBook | null>(null);
  const [editingBook, setEditingBook] = useState<LivreBook | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editAuthor, setEditAuthor] = useState('');
  const [generatingCoverIds, setGeneratingCoverIds] = useState<Set<string>>(new Set());
  const failedCoversRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    initDB()
      .then(() => setDbReady(true))
      .catch((err) => {
        console.error('Failed to initialize IndexedDB:', err);
        setLoadError('Could not open your local library storage.');
        setIsLoading(false);
      });
  }, []);

  const loadBooksAndProgress = async () => {
    try {
      const [all, progress] = await Promise.all([getAllBooks(), getAllProgressMap()]);
      setBooks(all);
      setProgressMap(progress);
      setLoadError(null);
    } catch (err) {
      console.error('Failed to load library:', err);
      setLoadError('Unable to load your saved books.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!dbReady) return;
    purgeCorruptedBooks()
      .then(() => loadBooksAndProgress())
      .catch(() => loadBooksAndProgress());
  }, [dbReady]);

  // Lazily generate covers only for books missing coverUrl
  useEffect(() => {
    if (books.length === 0) return;
    const booksNeedingCover = books.filter(
      (b) => !b.coverUrl && !failedCoversRef.current.has(b.id)
    );
    if (booksNeedingCover.length === 0) return;

    let isMounted = true;
    setGeneratingCoverIds(new Set(booksNeedingCover.map((b) => b.id)));

    (async () => {
      for (const b of booksNeedingCover) {
        if (!isMounted) break;
        try {
          const buffer = await b.fileBlob.arrayBuffer();
          const copy = new Uint8Array(buffer).slice();
          const loadingTask = pdfjsLib.getDocument({
            data: copy,
            isEvalSupported: false,
          });
          const pdf = await loadingTask.promise;
          const page1 = await pdf.getPage(1);
          const unscaled = page1.getViewport({ scale: 1.0 });
          const scale = 240 / Math.max(1, unscaled.width);
          const viewport = page1.getViewport({ scale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(viewport.width));
          canvas.height = Math.max(1, Math.round(viewport.height));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            await page1.render({ canvasContext: ctx, viewport }).promise;
            const coverUrl = canvas.toDataURL('image/jpeg', 0.84);
            b.coverUrl = coverUrl;
            await updateBook(b);
            if (isMounted) {
              setBooks((prev) =>
                prev.map((item) => (item.id === b.id ? { ...item, coverUrl } : item))
              );
            }
          }
          canvas.width = 0;
          canvas.height = 0;
          pdf.destroy();
        } catch (err) {
          failedCoversRef.current.add(b.id);
          console.warn(`Could not generate thumbnail for "${b.title}":`, err);
          if (isMounted) {
            setThumbnailNotice(
              'Some PDF covers could not be previewed and are shown with typographic bindings.'
            );
          }
        } finally {
          if (isMounted) {
            setGeneratingCoverIds((prev) => {
              const next = new Set(prev);
              next.delete(b.id);
              return next;
            });
          }
        }
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [books]);

  const handleUpload = async (book: LivreBook) => {
    await addBook(book);
    await loadBooksAndProgress();
    setUploadExpanded(false);
  };

  const requestDelete = (e: React.MouseEvent, book: LivreBook) => {
    e.preventDefault();
    e.stopPropagation();
    setBookToDelete(book);
  };

  const confirmDelete = async () => {
    if (!bookToDelete) return;
    try {
      await deleteBook(bookToDelete.id);
      setBookToDelete(null);
      await loadBooksAndProgress();
    } catch (err) {
      console.error('Failed to delete book:', err);
    }
  };

  const startEdit = (e: React.MouseEvent, book: LivreBook) => {
    e.preventDefault();
    e.stopPropagation();
    setEditingBook(book);
    setEditTitle(book.title);
    setEditAuthor(book.author || '');
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBook) return;
    const trimmedTitle = editTitle.trim();
    if (!trimmedTitle) return;

    const updated: LivreBook = {
      ...editingBook,
      title: trimmedTitle,
      author: editAuthor.trim() || undefined,
      updatedAt: Date.now(),
    };

    try {
      await updateBook(updated);
      setEditingBook(null);
      await loadBooksAndProgress();
    } catch (err) {
      console.error('Failed to update book metadata:', err);
    }
  };

  const { continueReading, recentlyAdded, finishedVolumes } = useMemo(
    () => categorizeLibraryBooks(books, progressMap),
    [books, progressMap]
  );

  const filteredBooks = useMemo(
    () =>
      filterAndSortBooks(books, progressMap, {
        query: filterQuery,
        sortBy,
        filterStatus,
      }),
    [books, progressMap, filterQuery, sortBy, filterStatus]
  );

  const isFiltering =
    Boolean(filterQuery.trim()) || filterStatus !== 'all' || sortBy !== 'recent';
  const showCuratedShelves = viewMode === 'shelves' && !isFiltering;
  const featuredBook = continueReading[0] ?? null;
  const featuredStatus = featuredBook
    ? getBookReadingStatus(featuredBook, progressMap[featuredBook.id])
    : null;

  return (
    <div className="library-room-page">
      {/* A. Top Editorial Navigation */}
      <header className="library-nav">
        <div className="library-nav-inner">
          <div className="library-nav-left">
            <Link to="/" className="library-wordmark">
              Livre
            </Link>
            <Link to="/" className="library-nav-link">
              Reading Room
            </Link>
            <span className="library-nav-link active" aria-current="page">
              Library
            </span>
          </div>

          <div className="library-nav-right">
            <span className="library-nav-count">
              {books.length} {books.length === 1 ? 'Volume' : 'Volumes'}
            </span>
            <button
              type="button"
              className="library-add-btn"
              onClick={() => setUploadExpanded((v) => !v)}
              aria-expanded={uploadExpanded || books.length === 0}
            >
              <span>+ Add PDF</span>
            </button>
          </div>
        </div>
      </header>

      <main className="library-container">
        {/* B. Library Introduction */}
        <section className="library-intro">
          <div>
            <h1 className="library-heading">Your Library</h1>
            <p className="library-subheading">
              A personal collection of books, manuscripts &amp; ideas.
            </p>
          </div>
        </section>

        {/* Compact Upload Panel (always open when empty, toggleable otherwise) */}
        {(uploadExpanded || (!isLoading && books.length === 0)) && (
          <div className="library-upload-drawer">
            <UploadForm onUpload={handleUpload} />
          </div>
        )}

        {loadError && (
          <div className="upload-status-banner error" role="alert" style={{ marginTop: '1rem' }}>
            <span className="status-indicator"><IconWarning size={16} /></span>
            <span>{loadError}</span>
          </div>
        )}

        {thumbnailNotice && (
          <div className="upload-status-banner" role="status" style={{ marginTop: '0.85rem' }}>
            <span>{thumbnailNotice}</span>
          </div>
        )}

        {/* Loading State */}
        {isLoading ? (
          <div className="library-loading-state" aria-busy="true">
            <p>Arranging your bookshelf…</p>
          </div>
        ) : books.length === 0 ? (
          /* Empty Library State */
          <div className="library-empty-state">
            <IconBooks size={40} />
            <h2 className="library-empty-title">Your bookshelf awaits its first volume</h2>
            <p className="library-empty-sub">
              Drop a PDF above to add it to your personal reading room. Covers, chapters, and reading progress stay privately in your browser.
            </p>
          </div>
        ) : (
          <>
            {/* C. Continue Reading Featured Section */}
            {showCuratedShelves && featuredBook && featuredStatus && (
              <section className="continue-section" aria-label="Continue Reading">
                <div className="section-eyebrow-row">
                  <h2 className="section-eyebrow">Continue Reading</h2>
                </div>

                <div
                  className={`continue-grid ${continueReading.length === 1 ? 'single' : ''}`}
                >
                  <article className="continue-featured-card">
                    <Link
                      to={`/reader/${featuredBook.id}`}
                      className="continue-cover-link"
                      title={`Continue reading "${featuredBook.title}"`}
                    >
                      <div className="volume-cover-casing">
                        {featuredBook.coverUrl ? (
                          <img
                            src={featuredBook.coverUrl}
                            alt={`Cover of ${featuredBook.title}`}
                            className="volume-cover-img"
                          />
                        ) : (
                          <div className="volume-fallback-cloth" style={{ padding: '0.75rem', background: '#1B382B', color: '#FBF7EF', minHeight: '148px' }}>
                            <span className="volume-fallback-title">{featuredBook.title}</span>
                          </div>
                        )}
                        <div className="volume-spine-crease" aria-hidden="true" />
                      </div>
                    </Link>

                    <div className="continue-info">
                      <h3 className="continue-title">{featuredBook.title}</h3>
                      {featuredBook.author && (
                        <span className="continue-author">{featuredBook.author}</span>
                      )}

                      <div className="continue-progress-meta">
                        <span>
                          Page {featuredStatus.lastPage} of {featuredBook.pageCount} ({featuredStatus.percent}%)
                        </span>
                        {featuredStatus.lastReadAt && (
                          <span>· Last read {formatShortDate(featuredStatus.lastReadAt)}</span>
                        )}
                      </div>

                      <div className="volume-progress-track" style={{ maxWidth: '280px' }}>
                        <div
                          className="volume-progress-fill"
                          style={{ width: `${featuredStatus.percent}%` }}
                        />
                      </div>

                      <div className="continue-actions">
                        <Link to={`/reader/${featuredBook.id}`} className="continue-cta">
                          Continue Reading →
                        </Link>
                      </div>
                    </div>
                  </article>

                  {continueReading.length > 1 && (
                    <div className="continue-secondary-list">
                      {continueReading.slice(1, 4).map((b) => {
                        const st = getBookReadingStatus(b, progressMap[b.id]);
                        return (
                          <Link
                            key={b.id}
                            to={`/reader/${b.id}`}
                            className="continue-mini-card"
                          >
                            <div className="continue-mini-thumb">
                              <div className="volume-cover-casing">
                                {b.coverUrl ? (
                                  <img src={b.coverUrl} alt="" className="volume-cover-img" />
                                ) : (
                                  <div style={{ height: '58px', background: '#1B382B' }} />
                                )}
                              </div>
                            </div>
                            <div className="continue-mini-text">
                              <span className="continue-mini-title">{b.title}</span>
                              <span className="continue-mini-sub">
                                Page {st.lastPage} of {b.pageCount} · {st.percent}%
                              </span>
                            </div>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* G. Search, Sort, Filter & View Controls */}
            <div className="library-controls-bar" role="region" aria-label="Library controls">
              <div className="controls-left">
                <div className="library-search-wrap">
                  <input
                    type="text"
                    value={filterQuery}
                    onChange={(e) => setFilterQuery(e.target.value)}
                    placeholder="Search by title or author…"
                    className="library-search-input"
                    aria-label="Search library"
                  />
                  {filterQuery && (
                    <button
                      type="button"
                      className="library-search-clear"
                      onClick={() => setFilterQuery('')}
                      aria-label="Clear search"
                    >
                      <IconClose size={12} />
                    </button>
                  )}
                </div>

                <div className="filter-pills" role="group" aria-label="Filter by reading status">
                  {(
                    [
                      ['all', 'All'],
                      ['reading', 'Reading'],
                      ['unread', 'Unread'],
                      ['finished', 'Finished'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      className={`filter-pill-btn ${filterStatus === val ? 'active' : ''}`}
                      onClick={() => setFilterStatus(val)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="controls-right">
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as LibrarySortBy)}
                  className="library-sort-select"
                  aria-label="Sort books"
                >
                  <option value="recent">Recently Added</option>
                  <option value="title">Title (A–Z)</option>
                  <option value="progress">Reading Progress</option>
                </select>

                <div className="view-mode-segmented" role="group" aria-label="Library view mode">
                  <button
                    type="button"
                    className={`view-seg-btn ${viewMode === 'shelves' ? 'active' : ''}`}
                    onClick={() => setViewMode('shelves')}
                  >
                    Shelves
                  </button>
                  <button
                    type="button"
                    className={`view-seg-btn ${viewMode === 'grid' ? 'active' : ''}`}
                    onClick={() => setViewMode('grid')}
                  >
                    Grid
                  </button>
                  <button
                    type="button"
                    className={`view-seg-btn ${viewMode === 'list' ? 'active' : ''}`}
                    onClick={() => setViewMode('list')}
                  >
                    List
                  </button>
                </div>
              </div>
            </div>

            {/* Curated Horizontal Bookshelves vs Filtered/Grid/List */}
            {showCuratedShelves ? (
              <>
                <BookshelfRow
                  title="Your Bookshelf"
                  subtitle="Complete collection"
                  books={books}
                  progressMap={progressMap}
                  generatingIds={generatingCoverIds}
                  onViewAll={books.length > 5 ? () => setViewMode('grid') : undefined}
                  onEdit={startEdit}
                  onDelete={requestDelete}
                />

                {shouldShowRecentlyAddedShelf(books) && (
                  <BookshelfRow
                    title="Recently Added"
                    subtitle="Newest manuscripts"
                    books={recentlyAdded}
                    progressMap={progressMap}
                    showAddedDate
                    generatingIds={generatingCoverIds}
                    onEdit={startEdit}
                    onDelete={requestDelete}
                  />
                )}

                {finishedVolumes.length > 0 && (
                  <BookshelfRow
                    title="Finished Volumes"
                    subtitle="Completed readings"
                    books={finishedVolumes}
                    progressMap={progressMap}
                    quiet
                    generatingIds={generatingCoverIds}
                    onEdit={startEdit}
                    onDelete={requestDelete}
                  />
                )}
              </>
            ) : filteredBooks.length === 0 ? (
              <div className="library-empty-state">
                <h2 className="library-empty-title">No matching volumes</h2>
                <p className="library-empty-sub">
                  Try clearing your search or switching status filters.
                </p>
              </div>
            ) : viewMode === 'list' ? (
              <div className="library-volumes-list">
                {filteredBooks.map((book) => (
                  <BookshelfVolume
                    key={book.id}
                    book={book}
                    progress={progressMap[book.id]}
                    variant="list"
                    showAddedDate
                    isGeneratingCover={!book.coverUrl && generatingCoverIds.has(book.id)}
                    onEdit={startEdit}
                    onDelete={requestDelete}
                  />
                ))}
              </div>
            ) : (
              <div className="library-volumes-grid">
                {filteredBooks.map((book) => (
                  <BookshelfVolume
                    key={book.id}
                    book={book}
                    progress={progressMap[book.id]}
                    variant="shelf"
                    showAddedDate
                    isGeneratingCover={!book.coverUrl && generatingCoverIds.has(book.id)}
                    onEdit={startEdit}
                    onDelete={requestDelete}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </main>

      {/* Edit Book Details Modal */}
      {editingBook && (
        <div className="modal-backdrop" onClick={() => setEditingBook(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Edit Volume Details</h3>
            <form onSubmit={saveEdit} className="edit-form">
              <div className="form-group">
                <label className="form-label" htmlFor="edit-title">Title</label>
                <input
                  id="edit-title"
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="modal-input"
                  required
                  autoFocus
                />
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="edit-author">Author</label>
                <input
                  id="edit-author"
                  type="text"
                  value={editAuthor}
                  onChange={(e) => setEditAuthor(e.target.value)}
                  placeholder="Author or creator name"
                  className="modal-input"
                />
              </div>

              <div className="modal-actions">
                <button
                  type="button"
                  className="modal-btn cancel"
                  onClick={() => setEditingBook(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="modal-btn confirm-primary">
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Safe Deletion */}
      {bookToDelete && (
        <div className="modal-backdrop" onClick={() => setBookToDelete(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Remove Volume</h3>
            <p className="modal-desc">
              Are you sure you want to remove <strong>"{bookToDelete.title}"</strong> from your library?
              All saved reading progress and bookmarks will be deleted.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="modal-btn cancel"
                onClick={() => setBookToDelete(null)}
              >
                Cancel
              </button>
              <button type="button" className="modal-btn confirm" onClick={confirmDelete}>
                Remove Book
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default LibraryPage;
