import React, { useRef } from 'react';
import { LivreBook, BookProgress } from '../persistence/types';
import { BookshelfVolume } from './BookshelfVolume';

export interface BookshelfRowProps {
  title: string;
  subtitle?: string;
  books: LivreBook[];
  progressMap: Record<string, BookProgress>;
  showAddedDate?: boolean;
  quiet?: boolean;
  generatingIds?: Set<string>;
  onViewAll?: () => void;
  onEdit: (e: React.MouseEvent, book: LivreBook) => void;
  onDelete: (e: React.MouseEvent, book: LivreBook) => void;
}

export const BookshelfRow: React.FC<BookshelfRowProps> = ({
  title,
  subtitle,
  books,
  progressMap,
  showAddedDate = false,
  quiet = false,
  generatingIds,
  onViewAll,
  onEdit,
  onDelete,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);

  if (books.length === 0) return null;

  const scrollShelf = (dir: 'left' | 'right') => {
    const el = trackRef.current;
    if (!el) return;
    const delta = Math.max(260, el.clientWidth * 0.7);
    el.scrollBy({ left: dir === 'right' ? delta : -delta, behavior: 'smooth' });
  };

  return (
    <section className={`shelf-section ${quiet ? 'is-quiet' : ''}`} aria-label={title}>
      <div className="shelf-section-header">
        <div className="shelf-heading-group">
          <h2 className="shelf-heading">{title}</h2>
          <span className="shelf-count-badge">{books.length}</span>
          {subtitle && <span className="shelf-subtitle">{subtitle}</span>}
        </div>

        <div className="shelf-header-actions">
          {books.length > 4 && (
            <div className="shelf-scroll-btns">
              <button
                type="button"
                className="shelf-scroll-btn"
                onClick={() => scrollShelf('left')}
                aria-label={`Scroll ${title} left`}
                title="Scroll left"
              >
                ‹
              </button>
              <button
                type="button"
                className="shelf-scroll-btn"
                onClick={() => scrollShelf('right')}
                aria-label={`Scroll ${title} right`}
                title="Scroll right"
              >
                ›
              </button>
            </div>
          )}
          {onViewAll && (
            <button type="button" className="shelf-view-all-btn" onClick={onViewAll}>
              Full shelf →
            </button>
          )}
        </div>
      </div>

      <div className="shelf-plank-wrap">
        <div className="shelf-alcove-backdrop" aria-hidden="true" />
        <div className="shelf-ledge" aria-hidden="true" />
        <div ref={trackRef} className="shelf-volumes-track">
          {books.map((book) => (
            <BookshelfVolume
              key={book.id}
              book={book}
              progress={progressMap[book.id]}
              variant="shelf"
              showAddedDate={showAddedDate}
              quiet={quiet}
              isGeneratingCover={!book.coverUrl && Boolean(generatingIds?.has(book.id))}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          ))}
        </div>
      </div>
    </section>
  );
};
