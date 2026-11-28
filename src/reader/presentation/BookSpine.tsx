import React from 'react';
import { PaperAppearanceMode } from '../engine/PageTextureCache';

interface BookSpineProps {
  paperMode: PaperAppearanceMode;
}

export const BookSpine: React.FC<BookSpineProps> = ({ paperMode }) => {
  return (
    <div
      className={`native-book-spine ${paperMode === 'printed' ? 'is-printed' : 'is-faithful'}`}
      aria-hidden="true"
    >
      <div className="native-gutter-shadow" />
      <div className="native-spine-crease" />
      <div className="native-page-highlight left" />
      <div className="native-page-highlight right" />
    </div>
  );
};
