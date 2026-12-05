import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter/wght.css';
import '../../../design/tokens.css';
import { HeroFallback } from '../HeroFallback';

/**
 * Dev-only page for screenshots and frame-rate checks of the home hero, laid out like the home page:
 * about 55% wide beside the headline on desktop, full width and 60vh tall on a phone.
 * Open /src/shell/hero/harness/index.html?theme=dark (add &fallback=1 for the still drawing).
 */
const params = new URLSearchParams(location.search);
document.documentElement.dataset.theme = params.get('theme') ?? 'light';
const HeroScene = lazy(() => import('../HeroScene'));

const css = `
  html, body { margin: 0; background: var(--bg); color: var(--ink); font-family: 'Inter Variable', system-ui, sans-serif; }
  .h { display: grid; grid-template-columns: 45% 55%; align-items: center; min-height: 100vh; max-width: 1440px; margin: 0 auto; }
  .h__copy { padding: 0 24px 0 72px; }
  .h__copy h1 { font-size: clamp(2.6rem, 5.6vw, 5.4rem); line-height: 1.02; letter-spacing: -0.035em; font-weight: 600; margin: 0 0 20px; }
  .h__copy p { font-size: 17px; line-height: 1.5; color: var(--ink-2); margin: 0; max-width: 32ch; }
  .h__art { height: min(78vh, 720px); }
  @media (max-width: 760px) {
    .h { grid-template-columns: 1fr; align-items: start; }
    .h__art { height: 60vh; order: -1; }
    .h__copy { padding: 0 16px 32px; }
    .h__copy h1 { font-size: 2.6rem; }
  }
`;

function Page() {
  return (
    <>
      <style>{css}</style>
      <main className="h">
        <div className="h__copy">
          <h1>Science you can hold.</h1>
          <p>Interactive labs that run on your phone's sensors.</p>
        </div>
        <div className="h__art">
          {params.has('fallback') ? (
            <HeroFallback />
          ) : (
            <Suspense fallback={<HeroFallback />}>
              <HeroScene />
            </Suspense>
          )}
        </div>
      </main>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Page />
  </StrictMode>,
);
