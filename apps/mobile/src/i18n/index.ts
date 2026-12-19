// The phone's texts in the active language (ADR 023). A component reads them with `useT()`, which
// also draws it again when the language changes, so a screen keeps its state. Plain functions
// called while a component renders (the `present` helpers) read `t()`.
import { getLocale, onLocaleChange, pick, type Locale } from '@jade/core';
import { useSyncExternalStore } from 'react';

import { en, type MobileMessages } from './en';
import { ptBR } from './pt-BR';

export type { MobileMessages } from './en';

const CATALOGS: Record<Locale, MobileMessages> = { en, 'pt-BR': ptBR };

/** The phone's texts in the active language. */
export function t(): MobileMessages {
  return pick(CATALOGS);
}

/** The active language; the component that calls it draws again when it changes. */
export function useLocale(): Locale {
  return useSyncExternalStore(onLocaleChange, getLocale);
}

/** The texts in the active language, for a component that draws again when it changes. */
export function useT(): MobileMessages {
  useLocale();
  return t();
}

/** The language tag the phone is set to, as Hermes' Intl reports it. */
export function systemLanguageTag(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return 'en';
  }
}
