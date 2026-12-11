import { Theme } from '@astryxdesign/core/theme';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import { App } from './App';
import './fonts';
import './app/tokens.css';
import { sumiTheme } from './theme/sumiTheme';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <Theme theme={sumiTheme} mode="dark">
        <App />
      </Theme>
    </StrictMode>,
  );
}
