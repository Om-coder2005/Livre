import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import UploadLandingPage from '../upload/UploadLandingPage';
import { ErrorBoundary } from '../components/ErrorBoundary';

const LibraryPage = lazy(() => import('../library/LibraryPage'));
const ReaderPage = lazy(() => import('../reader/ReaderPage'));

const RouteLoadingFallback: React.FC = () => (
  <div
    style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: '#FBF8F3',
      color: '#1B382B',
      fontFamily: "'Instrument Serif', Georgia, serif",
      fontSize: '1.4rem',
      letterSpacing: '0.04em',
    }}
  >
    Entering the reading room…
  </div>
);

const App: React.FC = () => {
  return (
    <ErrorBoundary>
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          <Route path="/" element={<UploadLandingPage />} />
          <Route path="/upload" element={<UploadLandingPage />} />
          <Route path="/library" element={<LibraryPage />} />
          <Route path="/reader/:bookId" element={<ReaderPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
};

export default App;
