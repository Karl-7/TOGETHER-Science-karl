// Route table. Owned by the shell; each space lives in its own folder with its own owner.
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { lazy, Suspense, type ReactNode } from 'react';
import { Frame } from './Frame';
import { NotFound } from './NotFound';
import { useT } from '../i18n';
import { shellMessages } from './messages';

const Home = lazy(() => import('./Home'));
const Course = lazy(() => import('../course/CoursePage'));
const Player = lazy(() => import('../player/PlayerPage'));
const Create = lazy(() => import('../creator/CreatorPage'));
const Community = lazy(() => import('../creator/CommunityPage'));
const LabPlayer = lazy(() => import('../creator/LabPlayerPage'));

/** Spaces of the earlier version are no longer reachable; their code stays in its folders. */
const RETIRED = ['/library/*', '/studio/*', '/classroom', '/kits', '/evidence', '/atlas', '/compare', '/sandbox', '/setup/*', '/equations/*', '/lab'];

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Frame />}>
          <Route path="/" element={<Page><Home /></Page>} />
          <Route path="/course/:courseId" element={<Page><Course /></Page>} />
          <Route path="/play/:experimentId" element={<Page><Player /></Page>} />
          <Route path="/create" element={<Page><Create /></Page>} />
          <Route path="/community" element={<Page><Community /></Page>} />
          <Route path="/lab/:labId" element={<Page><LabPlayer /></Page>} />
          {RETIRED.map((path) => (
            <Route key={path} path={path} element={<Navigate to="/" replace />} />
          ))}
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
  return (
    <div className="shell-loading" role="status" aria-busy="true" aria-label={t('frame.loading')}>
      <span className="skeleton skeleton--text shell-loading__eyebrow" />
      <span className="skeleton skeleton--title" />
      <span className="skeleton skeleton--text shell-loading__line" />
      <span className="skeleton skeleton--media shell-loading__media" />
    </div>
  );
}
