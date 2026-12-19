import { setLocale } from '@jade/core';
import { describe, expect, it } from 'vitest';

import { dueText, outcomeText } from '../features/review/present';
import { shortDate } from '../features/stats/present';

import { en } from './en';
import { ptBR } from './pt-BR';
import { t } from './index';

/** Every key of a catalog, nested ones as dotted paths, with the arity of each function. */
function shapeOf(value: unknown, prefix = ''): string[] {
  if (typeof value === 'function') return [`${prefix}/${String(value.length)}`];
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, inner]) =>
    shapeOf(inner, prefix === '' ? key : `${prefix}.${key}`),
  );
}

describe('phone texts (ADR 023)', () => {
  it('gives every entry in Brazilian Portuguese, with the same parameters', () => {
    expect(shapeOf(ptBR)).toEqual(shapeOf(en));
  });

  it('leaves no entry empty', () => {
    const empty = Object.entries({ en, ptBR }).flatMap(([name, catalog]) =>
      shapeOf(catalog)
        .filter((key) => {
          const value = key
            .split('/')[0]
            ?.split('.')
            .reduce<unknown>((at, part) => (at as Record<string, unknown>)[part], catalog);
          return value === '';
        })
        .map((key) => `${name}:${key}`),
    );
    expect(empty).toEqual([]);
  });
});

describe('switching the language', () => {
  it('gives the words of the chosen language to the screens and their helpers', () => {
    try {
      setLocale('pt-BR');
      expect(t().nav.settings).toBe('Configurações');
      expect(dueText({ reviewed: 2, remaining: 3 })).toBe('2 / 5 para hoje');
      expect(shortDate('2026-12-19')).toBe('19 dez');
      expect(
        outcomeText({
          phase: 'answered',
          wasCorrect: true,
          card: { options: [{ id: 'a', text: 'MCP', mark: 'correct' }] },
        } as unknown as Parameters<typeof outcomeText>[0]),
      ).toBe('Correto.');
      setLocale('en');
      expect(t().nav.settings).toBe('Settings');
      expect(shortDate('2026-12-19')).toBe('Dec 19');
    } finally {
      setLocale('en');
    }
  });
});
