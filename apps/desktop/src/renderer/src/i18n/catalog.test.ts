import { describe, expect, it } from 'vitest';

import { en } from './en';
import { ptBR } from './pt-BR';

/** Every key of a catalog, nested ones as dotted paths, with the arity of each function. */
function shapeOf(value: unknown, prefix = ''): string[] {
  if (typeof value === 'function') return [`${prefix}/${String(value.length)}`];
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, inner]) =>
    shapeOf(inner, prefix === '' ? key : `${prefix}.${key}`),
  );
}

describe('window texts (ADR 023)', () => {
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
