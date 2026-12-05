// Route table. Owned by the shell; each space lives in its own folder with its own owner.
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { lazy, Suspense, type ReactNode } from 'react';
import { Frame } from './Frame';
import { NotFound } from './NotFound';
import { useT } from '../i18n';
import { shellMessages } from './messages';

const Home = lazy(() => import('./Home'));
const Course = lazy(() => import('../course/CoursePage'));
const Player = lazy(() => import('../player/PlayerPage'));
const Lab = lazy(() => import('../lab/LabPage'));
const Studio = lazy(() => import('../studio/StudioPage'));
const Library = lazy(() => import('../library/LibraryPage'));
const Classroom = lazy(() => import('../classroom/ClassroomPage'));
const Kits = lazy(() => import('../kits/KitsPage'));
const Evidence = lazy(() => import('../evidence/EvidencePage'));
const Atlas = lazy(() => import('../atlas/AtlasPage'));
const Compare = lazy(() => import('../compare/ComparePage'));
const Sandbox = lazy(() => import('../virtual/SandboxPage'));
const SetupCard = lazy(() => import('../print/SetupCardPage'));
const Equations = lazy(() => import('../equations/EquationsPage'));

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Frame />}>
          <Route path="/" element={<Page><Home /></Page>} />
          <Route path="/course/:courseId" element={<Page><Course /></Page>} />
          <Route path="/play/:experimentId" element={<Page><Player /></Page>} />
          <Route path="/lab/:experimentId?" element={<Page><Lab /></Page>} />
          <Route path="/studio/:experimentId?" element={<Page><Studio /></Page>} />
          <Route path="/library" element={<Page><Library /></Page>} />
          <Route path="/classroom" element={<Page><Classroom /></Page>} />
          <Route path="/kits" element={<Page><Kits /></Page>} />
          <Route path="/evidence" element={<Page><Evidence /></Page>} />
          <Route path="/atlas" element={<Page><Atlas /></Page>} />
          <Route path="/compare" element={<Page><Compare /></Page>} />
          <Route path="/sandbox" element={<Page><Sandbox /></Page>} />
          <Route path="/setup/:experimentId" element={<Page><SetupCard /></Page>} />
          <Route path="/equations/:experimentId?" element={<Page><Equations /></Page>} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

/** Per-page suspense so the frame stays put while a space loads. */
function Page({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Loading />}>{children}</Suspense>;
}

function Loading() {
  const t = useT(shellMessages);
  return <div className="shell-loading" aria-busy="true" aria-label={t('frame.loading')} />;
}
