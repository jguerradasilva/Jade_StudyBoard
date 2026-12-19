import { afterEach, describe, expect, it } from 'vitest';

import { ClaudeError } from '../claude/errors';
import { describeNextReview } from '../viewmodels/collection-cards';
import { describeInterval } from '../viewmodels/interval';
import { languageChoices } from '../viewmodels/profile-form';
import { syncSummary } from '../viewmodels/sync-folder';
import { coreEn } from './core-en';
import { corePtBR } from './core-pt-BR';
import {
  coreMessages,
  formatNumber,
  getLocale,
  isLocale,
  LOCALE_NAMES,
  LOCALES,
  onLocaleChange,
  resolveLocale,
  setLocale,
} from './index';

/** Every key of a catalog, nested ones as dotted paths. */
function keysOf(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [prefix];
  return Object.entries(value).flatMap(([key, inner]) =>
    keysOf(inner, prefix === '' ? key : `${prefix}.${key}`),
  );
}

describe('interface language', () => {
  afterEach(() => {
    setLocale('en');
  });

  it('takes Portuguese from any Portuguese system, and English otherwise', () => {
    expect(resolveLocale('pt-BR')).toBe('pt-BR');
    expect(resolveLocale('pt_PT')).toBe('pt-BR');
    expect(resolveLocale('PT')).toBe('pt-BR');
    expect(resolveLocale('en-US')).toBe('en');
    expect(resolveLocale('fr')).toBe('en');
    expect(resolveLocale(null)).toBe('en');
    expect(isLocale('pt-BR')).toBe(true);
    expect(isLocale('pt')).toBe(false);
  });

  it('names each language in itself', () => {
    expect(LOCALES.map((locale) => LOCALE_NAMES[locale])).toEqual([
      'English',
      'Português (Brasil)',
    ]);
  });

  it('gives the same entries in every language', () => {
    expect(keysOf(corePtBR)).toEqual(keysOf(coreEn));
  });

  it('switches the core texts and tells the listeners', () => {
    const heard: string[] = [];
    const stop = onLocaleChange((locale) => heard.push(locale));
    setLocale('pt-BR');
    expect(getLocale()).toBe('pt-BR');
    expect(heard).toEqual(['pt-BR']);
    expect(coreMessages().nextReview.today).toBe('Hoje');
    expect(new ClaudeError('cancelled').message).toBe('O pedido foi cancelado.');
    expect(describeInterval('2026-01-01T00:00:00Z', '2026-01-01T00:10:00Z')).toBe('10min');
    expect(describeInterval('2026-01-01T00:00:00Z', '2027-07-02T12:00:00Z')).toBe('1,5 anos');
    expect(formatNumber(1.5)).toBe('1,5');
    expect(describeNextReview('2026-01-03T12:00:00Z', new Date('2026-01-01T23:59:59Z'))).toBe(
      'Em 2 dias',
    );
    expect(syncSummary({ folder: null, lastSync: null, running: false }, new Date()).text).toBe(
      'A sincronização não está configurada',
    );
    expect(languageChoices('en')[0]).toEqual(['en', 'Inglês']);
    stop();
    setLocale('en');
    expect(heard).toEqual(['pt-BR']);
    expect(new ClaudeError('cancelled').message).toBe('The request was cancelled.');
  });
});
