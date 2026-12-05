// Dev-only preview entry: /src/sims/harness.html?sim=<id>&theme=dark
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../design/tokens.css';
import { SimGallery } from './SimGallery';

const q = new URLSearchParams(location.search);
const theme = q.get('theme');
if (theme) document.documentElement.setAttribute('data-theme', theme);
document.body.style.background = 'var(--bg)';
document.body.style.margin = '0';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SimGallery initial={q.get('sim') ?? undefined} />
  </StrictMode>,
);
