import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { designTokenVariables } from './tokens';

describe('design token variables', () => {
  it('names each token as a CSS variable', () => {
    expect(designTokenVariables()).toMatchObject({
      '--background': '#F6F6F3',
      '--selected-text': '#00704A',
      '--primary': '#00A86B',
      '--chrome-deep': '#141518',
      '--warning-surface': '#FDF6E9',
      '--radius-small': '8px',
      '--font-family': 'Inter',
    });
  });

  it('defines every variable the style sheet uses, and the style sheet has no colour of its own', () => {
    const css = readFileSync(join(import.meta.dirname, 'styles.css'), 'utf8');
    const used = new Set([...css.matchAll(/var\((--[a-z-]+)\)/g)].map((match) => match[1]));
    const declared = new Set([...css.matchAll(/^\s*(--[a-z-]+):/gm)].map((match) => match[1]));
    const tokens = new Set(Object.keys(designTokenVariables()));
    const missing = [...used].filter((name) => !tokens.has(name ?? '') && !declared.has(name));
    expect(missing).toEqual([]);
    expect(css.match(/#[0-9a-f]{3,8}\b|rgba?\(/gi) ?? []).toEqual([]);
  });
});
