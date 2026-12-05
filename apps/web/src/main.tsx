import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './shell/App';
import { applyTheme, useTheme, type Theme } from './state';
import '@fontsource-variable/inter/wght.css';
import './design/tokens.css';

/**
 * Light is the default for everyone: classrooms are bright and projectors wash dark pages out. The operating
 * system's dark preference is ignored until the person picks Dark themselves (a high-contrast preference is
 * still honoured, it is an accessibility need).
 */
function lightUnlessChosen() {
  const s = useTheme.getState();
  if (s.choice !== 'system' || s.resolved !== 'dark') return;
  const resolved: Theme = 'light';
  applyTheme(resolved, 'system');
  useTheme.setState({ resolved, theme: resolved });
}
lightUnlessChosen();
useTheme.subscribe(lightUnlessChosen);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

import { registerOffline } from './offline/register';
registerOffline();
