// Route table. Owned by the shell; each space lives in its own folder with its own owner.
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { lazy, Suspense, type ReactNode } from 'react';
import { Frame } from './Frame';
import { NotFound } from './NotFound';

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
      <Routes>
        <Route element={<Frame />}>
          <Route path="/" element={<Page><Home /></Page>} />
          <Route path="/lab/:experimentId?" element={<Page><Lab /></Page>} />
          <Route path="/studio/:experimentId?" element={<Page><Studio /></Page>} />
          <Route path="/library" element={<Page><Library /></Page>} />
          <Route path="/classroom" element={<Page><Classroom /></Page>} />
          <Route path="/kits" element={<Page><Kits /></Page>} />
          <Route path="/evidence" element={<Page><Evidence /></Page>} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

/** Per-page suspense so the frame stays put while a space loads. */
function Page({ children }: { children: ReactNode }) {
  return <Suspense fallback={<div className="shell-loading" aria-busy="true" aria-label="Loading" />}>{children}</Suspense>;
}
