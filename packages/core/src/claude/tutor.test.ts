import { describe, expect, it } from 'vitest';

import type { Card } from '../schema/card';
import { noMedia } from '../schema/media';
import { DEFAULT_GENERATION_PROFILE } from '../schema/profile';
import { createFakeClaudeApi, makeResponse } from '../testing/fake-claude';
import { makeCard } from '../testing/fixtures';
import { ClaudeError } from './errors';
import { askTutor } from './tutor';

const card: Card = { ...makeCard(1), media: noMedia(), deletedAt: null };

const profile = { ...DEFAULT_GENERATION_PROFILE, styleInstructions: 'Short scenario questions.' };

function contrastCard(overrides: Record<string, unknown> = {}) {
  return {
    question: 'Which one is an open protocol for tools?',
    options: [
      { id: 'a', text: 'Model Context Protocol' },
      { id: 'b', text: 'An SDK for agents' },
      { id: 'c', text: 'Prompt caching' },
      { id: 'd', text: 'A JSON schema' },
    ],
    correctOptionIds: ['a'],
    explanation: 'MCP is a protocol; the SDK is a library.',
    tags: ['MCP', 'mcp ', 'Agents'],
    ...overrides,
  };
}

function answer(json: unknown) {
  return makeResponse({ text: JSON.stringify(json) });
}

describe('askTutor', () => {
  it('sends the profile, the card and the chosen option, and gives the contrast card', async () => {
    const { api, requests } = createFakeClaudeApi([
      answer({
        explanation: '  The SDK uses MCP; it is not the protocol.  ',
        contrastCards: [contrastCard()],
      }),
    ]);
    const result = await askTutor(api, { card, chosenOptionIds: ['b'], profile });

    expect(result.promptVersion).toBe('t1');
    expect(result.explanation).toBe('The SDK uses MCP; it is not the protocol.');
    // It has the source of the card it came from, and tidy tags.
    expect(result.contrast?.source).toEqual(card.source);
    expect(result.contrast?.tags).toEqual(['mcp', 'agents']);

    const request = requests[0];
    expect(JSON.stringify(request?.system)).toContain('Short scenario questions.');
    const content = JSON.stringify(request?.messages);
    expect(content).toContain(card.question);
    expect(content).toContain('Claude Agent SDK');
    expect(request?.output_config.effort).toBe('low');
  });

  it('drops a contrast card that breaks a rule of a card and keeps the explanation', async () => {
    const { api } = createFakeClaudeApi([
      answer({
        explanation: 'Because.',
        contrastCards: [contrastCard({ correctOptionIds: ['a', 'b'] })],
      }),
      answer({
        explanation: 'Because.',
        contrastCards: [contrastCard({ options: contrastCard().options.slice(0, 3) })],
      }),
      answer({ explanation: 'Because.', contrastCards: [] }),
    ]);
    for (let run = 0; run < 3; run += 1) {
      const result = await askTutor(api, { card, chosenOptionIds: ['b'], profile });
      expect(result.explanation).toBe('Because.');
      expect(result.contrast).toBeNull();
    }
  });

  it('fails on an answer with no explanation, or one cut short', async () => {
    const { api } = createFakeClaudeApi([
      answer({ explanation: ' ', contrastCards: [] }),
      makeResponse({ stopReason: 'max_tokens', text: '{"expl' }),
    ]);
    await expect(askTutor(api, { card, chosenOptionIds: ['b'], profile })).rejects.toBeInstanceOf(
      ClaudeError,
    );
    await expect(askTutor(api, { card, chosenOptionIds: ['b'], profile })).rejects.toMatchObject({
      kind: 'truncated',
    });
  });
});
