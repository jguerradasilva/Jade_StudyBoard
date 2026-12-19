import { setLocale } from '@jade/core';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { call } from './api';
import { App } from './App';
import './styles.css';
import { applyDesignTokens } from './tokens';

applyDesignTokens(document.documentElement);

const root = document.getElementById('root');
if (!root) throw new Error('The page has no root element.');

// The first screen is drawn in the language chosen on this computer (ADR 023).
void call('preferences:get', null)
  .then((preferences) => {
    setLocale(preferences.locale);
    document.documentElement.lang = preferences.locale;
  })
  .catch(() => undefined)
  .finally(() => {
    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  });
