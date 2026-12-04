// Route table. Owned by the shell agent; each space lives in its own folder with its own owner.
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { lazy, Suspense } from 'react';

const Home = lazy(() => import('./Home'));
const Lab = lazy(() => import('../lab/LabPage'));
const Studio = lazy(() => import('../studio/StudioPage'));
const Library = lazy(() => import('../library/LibraryPage'));
const Classroom = lazy(() => import('../classroom/ClassroomPage'));
const Kits = lazy(() => import('../kits/KitsPage'));
const Evidence = lazy(() => import('../evidence/EvidencePage'));

export function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/lab/:experimentId?" element={<Lab />} />
          <Route path="/studio/:experimentId?" element={<Studio />} />
          <Route path="/library" element={<Library />} />
          <Route path="/classroom" element={<Classroom />} />
          <Route path="/kits" element={<Kits />} />
          <Route path="/evidence" element={<Evidence />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
