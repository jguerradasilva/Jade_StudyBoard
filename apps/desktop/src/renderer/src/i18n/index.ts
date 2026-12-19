// The window's texts in the active language (ADR 023). The App listens to the language and draws
// everything again when it changes, so a screen reads `t()` while it renders and keeps its state.
import { getLocale, onLocaleChange, pick, type Locale } from '@jade/core';
import { useSyncExternalStore } from 'react';

import { en, type DesktopMessages } from './en';
import { ptBR } from './pt-BR';

export type { DesktopMessages } from './en';

const CATALOGS: Record<Locale, DesktopMessages> = { en, 'pt-BR': ptBR };

/** The window's texts in the active language. */
export function t(): DesktopMessages {
  return pick(CATALOGS);
}

/** The active language; the component that calls it draws again when it changes. */
export function useLocale(): Locale {
  return useSyncExternalStore(onLocaleChange, getLocale);
}
