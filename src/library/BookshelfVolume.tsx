import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { LivreBook, BookProgress } from '../persistence/types';
import { IconEdit, IconTrash } from '../icons/Icons';
import { formatShortDate, getBookReadingStatus } from './libraryModel';

export interface BookshelfVolumeProps {
  book: LivreBook;
  progress?: BookProgress;
  variant?: 'shelf' | 'list';
  showAddedDate?: boolean;
  quiet?: boolean;
  isGeneratingCover?: boolean;
  onEdit: (e: React.MouseEvent, book: LivreBook) => void;
  onDelete: (e: React.MouseEvent, book: LivreBook) => void;
}

export const BookshelfVolume: React.FC<BookshelfVolumeProps> = ({
  book,
  progress,
  variant = 'shelf',
  showAddedDate = false,
  quiet = false,
  isGeneratingCover = false,
  onEdit,
  onDelete,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const status = getBookReadingStatus(book, progress);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  const toggleMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMenuOpen((prev) => !prev);
  };

  const renderCoverVisual = () => {
    if (book.coverUrl) {
      return (
        <div className="volume-cover-casing">
          <img
            src={book.coverUrl}
            alt={`Cover of ${book.title}`}
            className="volume-cover-img"
            loading="lazy"
          />
          <div className="volume-spine-crease" aria-hidden="true" />
          <div className="volume-edge-highlight" aria-hidden="true" />
        </div>
      );
    }

    if (isGeneratingCover) {
      return (
        <div className="volume-cover-casing is-loading" aria-label="Loading cover">
          <div className="volume-cover-shimmer" />
          <div className="volume-spine-crease" aria-hidden="true" />
        </div>
      );
    }

    return (
      <div className="volume-cover-casing is-fallback">
        <div className="volume-fallback-cloth">
          <span className="volume-fallback-rule" aria-hidden="true" />
          <span className="volume-fallback-title">{book.title}</span>
          {book.author && (
            <span className="volume-fallback-author">{book.author}</span>
          )}
          <span className="volume-fallback-pages">{book.pageCount} pp.</span>
        </div>
        <div className="volume-spine-crease" aria-hidden="true" />
      </div>
    );
  };

  const renderContextMenu = () => (
    <div className="volume-menu-wrap" ref={menuRef} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="volume-menu-btn"
        onClick={toggleMenu}
        aria-label={`Actions for ${book.title}`}
        aria-expanded={menuOpen}
        title="Volume actions"
      >
        ⋮
      </button>

      {menuOpen && (
        <div className="volume-menu-dropdown" role="menu">
          <button
            type="button"
            role="menuitem"
            className="volume-menu-item"
            onClick={(e) => {
              setMenuOpen(false);
              onEdit(e, book);
            }}
          >
            <IconEdit size={14} />
            <span>Edit Details</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="volume-menu-item danger"
            onClick={(e) => {
              setMenuOpen(false);
              onDelete(e, book);
            }}
          >
            <IconTrash size={14} />
            <span>Remove Book</span>
          </button>
        </div>
      )}
    </div>
  );

  if (variant === 'list') {
    return (
      <article className={`library-list-row ${quiet ? 'is-quiet' : ''}`}>
        <Link
          to={`/reader/${book.id}`}
          className="list-row-link"
          title={`Open "${book.title}"`}
        >
          <div className="list-row-thumb">{renderCoverVisual()}</div>
          <div className="list-row-main">
            <h3 className="list-row-title">{book.title}</h3>
            <div className="list-row-meta">
              {book.author && <span className="list-row-author">{book.author}</span>}
              {book.author && <span aria-hidden="true">·</span>}
              <span>{book.pageCount} pages</span>
              {showAddedDate && book.createdAt > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Added {formatShortDate(book.createdAt)}</span>
                </>
              )}
            </div>
          </div>
          <div className="list-row-progress">
            {status.isFinished ? (
              <span className="volume-status-pill finished">Finished</span>
            ) : status.isInProgress ? (
              <div className="list-progress-wrap">
                <span className="volume-progress-label">
                  Page {status.lastPage} of {book.pageCount} ({status.percent}%)
                </span>
                <div className="volume-progress-track">
                  <div
                    className="volume-progress-fill"
                    style={{ width: `${status.percent}%` }}
                  />
                </div>
              </div>
            ) : (
              <span className="volume-status-pill unread">Unread</span>
            )}
          </div>
        </Link>
        {renderContextMenu()}
      </article>
    );
  }

  return (
    <article className={`shelf-volume ${quiet ? 'is-quiet' : ''}`}>
      <div className="shelf-volume-stage">
        <Link
          to={`/reader/${book.id}`}
          className="shelf-volume-cover-link"
          title={`Open "${book.title}" in Livre`}
        >
          {renderCoverVisual()}
        </Link>
        {renderContextMenu()}
      </div>

      <div className="shelf-volume-meta">
        <Link to={`/reader/${book.id}`} className="shelf-volume-title" title={book.title}>
          {book.title}
        </Link>
        {book.author && (
          <span className="shelf-volume-author" title={book.author}>
            {book.author}
          </span>
        )}
        {showAddedDate && book.createdAt > 0 && (
          <span className="shelf-volume-date">Added {formatShortDate(book.createdAt)}</span>
        )}

        <div className="shelf-volume-progress">
          {status.isFinished ? (
            <span className="volume-status-pill finished">Finished</span>
          ) : status.isInProgress ? (
            <>
              <div className="volume-progress-track" aria-label={`${status.percent}% read`}>
                <div
                  className="volume-progress-fill"
                  style={{ width: `${status.percent}%` }}
                />
              </div>
              <span className="volume-progress-text">
                {status.percent}% · p. {status.lastPage}
              </span>
            </>
          ) : (
            <span className="volume-status-text">
              {book.pageCount} {book.pageCount === 1 ? 'page' : 'pages'}
            </span>
          )}
        </div>
      </div>
    </article>
  );
};
