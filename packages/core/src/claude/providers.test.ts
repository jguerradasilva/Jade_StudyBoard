import { describe, expect, it } from 'vitest';

import { looksLikeApiKey, replaceKeyShaped } from './key-shapes';
import {
  CHAT_MODELS,
  draftingModels,
  MODEL_ID_PATTERN,
  PROVIDER_NAMES,
  PROVIDERS,
  suggestModel,
} from './providers';

describe('providers', () => {
  it('names every provider and its chat, with pages on HTTPS only', () => {
    for (const provider of PROVIDERS) {
      const names = PROVIDER_NAMES[provider];
      expect(names.company).not.toBe('');
      expect(names.assistant).not.toBe('');
      expect(names.keyPage).toMatch(/^https:\/\//);
      expect(names.chatPage).toMatch(/^https:\/\//);
      expect(CHAT_MODELS[provider]).toMatch(MODEL_ID_PATTERN);
    }
  });

  it('keeps the models that can draft, newest first', () => {
    const listed = [
      'gpt-4.1',
      'text-embedding-3-large',
      'gpt-5.2-mini',
      'whisper-1',
      'gpt-5.2',
      'gpt-5.2',
      'gpt-image-1',
      'dall-e-3',
      'gpt-5.2-2026-01-15',
      'not a model id',
    ];
    expect(draftingModels('openai', listed)).toEqual([
      'gpt-5.2',
      'gpt-5.2-mini',
      'gpt-5.2-2026-01-15',
      'gpt-4.1',
    ]);
    expect(
      draftingModels('gemini', [
        'gemini-2.0-flash',
        'gemini-2.5-pro',
        'gemini-embedding-001',
        'gemini-2.5-flash',
        'gemini-2.5-flash-image',
        'gemma-3',
        'gpt-5.2',
      ]),
    ).toEqual(['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash']);
  });

  it('leaves out the OpenAI models that Chat Completions does not serve', () => {
    expect(
      draftingModels('openai', ['gpt-5.2-pro', 'o3-pro', 'o3-pro-2025-06-10', 'gpt-5.2', 'o3']),
    ).toEqual(['gpt-5.2', 'o3']);
    // A Gemini "pro" is its general model.
    expect(draftingModels('gemini', ['gemini-2.5-pro'])).toEqual(['gemini-2.5-pro']);
  });

  it('suggests the newest general model, or nothing when the list has none', () => {
    expect(suggestModel('openai', ['gpt-4.1', 'gpt-5.2-mini', 'gpt-5.2', 'o3'])).toBe('gpt-5.2');
    expect(suggestModel('openai', ['gpt-5.2-mini', 'o3'])).toBe('gpt-5.2-mini');
    expect(suggestModel('openai', ['o3'])).toBe('o3');
    expect(suggestModel('gemini', ['gemini-2.5-flash', 'gemini-2.5-pro'])).toBe('gemini-2.5-pro');
    expect(suggestModel('gemini', ['gemini-2.5-flash-lite', 'gemini-2.5-flash'])).toBe(
      'gemini-2.5-flash',
    );
    expect(suggestModel('gemini', ['text-embedding-004'])).toBeNull();
  });

  it('refuses a model id that could change a URL', () => {
    for (const id of ['gpt-5.2', 'gemini-2.5-pro', 'ft:gpt-4.1:org:name']) {
      expect(id).toMatch(MODEL_ID_PATTERN);
    }
    for (const id of ['', '../models', 'a/b', 'a?key=1', 'a b', '-x', 'a'.repeat(101)]) {
      expect(id).not.toMatch(MODEL_ID_PATTERN);
    }
  });
});

describe('key shapes', () => {
  const openai = `sk-proj-${'aB3'.repeat(16)}`;
  const google = `AIza${'Sy9_'.repeat(9)}`;
  const anthropic = `sk-ant-api03-${'x1'.repeat(20)}`;

  it('sees a key of any provider in content', () => {
    for (const key of [openai, google, anthropic]) {
      expect(looksLikeApiKey(`my key is ${key}, keep it`)).toBe(true);
    }
  });

  it('lets ordinary text about keys through', () => {
    for (const text of [
      'Keys start with sk-ant- or sk- or AIza.',
      'A task-oriented-step-by-step-guide-to-everything-in-the-exam',
      'ask-the-right-questions-before-you-answer-anything',
      'sk-ant-short',
    ]) {
      expect(looksLikeApiKey(text)).toBe(false);
    }
  });

  it('takes every key-shaped run out of a message', () => {
    const message = `Incorrect API key provided: ${openai}. Also ${google} and ${anthropic}.`;
    const clean = replaceKeyShaped(message, '[key]');
    expect(clean).toBe('Incorrect API key provided: [key]. Also [key] and [key].');
  });
});
