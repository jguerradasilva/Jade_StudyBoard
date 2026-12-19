import { describe, expect, it } from 'vitest';

import { captureFromText } from '../capture/capture';
import { DEFAULT_GENERATION_PROFILE } from '../schema/profile';
import type { MessageRequest } from './api';
import { CHAT_MODEL, createChatClaudeApi, readChatAnswer, renderChatPrompt } from './chat';
import { buildDraftRequest, draftCards } from './draft';
import { ClaudeError } from './errors';

const PAGE = [
  'A review log records the rating you gave and the time of the review.',
  'Rating a card Again sends it back to a short relearning step before it returns.',
  'Desired retention is the chance of remembering a card when it comes back for review.',
].join('\n\n');

function capture() {
  const captured = captureFromText({ text: PAGE, capturedAt: '2026-12-19T09:00:00.000Z' });
  if (!captured.ok) throw new Error(captured.error);
  return captured.capture;
}

const profile = DEFAULT_GENERATION_PROFILE;

const card = {
  question: 'What does a review log keep?',
  options: [
    { id: 'a', text: 'The rating and the time' },
    { id: 'b', text: 'Only the card text' },
    { id: 'c', text: 'Nothing at all' },
  ],
  correctOptionIds: ['a'],
  explanation: 'Each log keeps the rating and when it was given.',
  source: { section: 'Notes', excerpt: 'A review log records the rating you gave' },
  tags: ['logs'],
};

const request = (): MessageRequest =>
  buildDraftRequest({
    capture: capture(),
    profile,
    settings: { cardCount: 1, optionsPerCard: 3 },
  }).request;

describe('renderChatPrompt', () => {
  it('puts the generation profile, the page and the answer schema in one text', () => {
    const prompt = renderChatPrompt(request());
    expect(prompt.text).toContain('<generation_profile>');
    expect(prompt.text).toContain('Desired retention is the chance');
    expect(prompt.text).toContain('```json');
    expect(prompt.text).toContain(JSON.stringify(request().output_config.format.schema));
    expect(prompt.leftOutImages).toBe(0);
  });

  it('counts the images it leaves out', () => {
    const base = request();
    const withImage: MessageRequest = {
      ...base,
      messages: [
        {
          role: 'user',
          content: [
            ...base.messages[0].content,
            { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
          ],
        },
      ],
    };
    const prompt = renderChatPrompt(withImage);
    expect(prompt.leftOutImages).toBe(1);
    expect(prompt.text).not.toContain('AAAA');
  });
});

describe('readChatAnswer', () => {
  const schema = { type: 'object', required: ['cards'] };

  it('reads the JSON of a code block with words around it', () => {
    const pasted = `Here are your cards:\n\n\`\`\`json\n${JSON.stringify({ cards: [card] }, null, 2)}\n\`\`\`\n\nGood luck!`;
    expect(readChatAnswer(pasted, schema)).toBe(JSON.stringify({ cards: [card] }));
  });

  it('reads bare JSON', () => {
    expect(readChatAnswer(`  ${JSON.stringify({ cards: [] })}  `, schema)).toBe('{"cards":[]}');
  });

  it('refuses text without the JSON, or without the required fields', () => {
    expect(readChatAnswer('Sorry, I cannot help with that.', schema)).toBeNull();
    expect(readChatAnswer('{"verdicts": []}', schema)).toBeNull();
    expect(readChatAnswer('[1, 2]', schema)).toBeNull();
    expect(readChatAnswer('{"cards": [', schema)).toBeNull();
  });
});

describe('createChatClaudeApi', () => {
  it('drafts with every check of the API path', async () => {
    const prompts: string[] = [];
    const api = createChatClaudeApi((prompt) => {
      prompts.push(prompt.text);
      const bad = { ...card, correctOptionIds: ['z'] };
      return Promise.resolve('```json\n' + JSON.stringify({ cards: [card, bad] }) + '\n```');
    });
    const result = await draftCards(api, {
      capture: capture(),
      profile,
      settings: { cardCount: 2, optionsPerCard: 3 },
    });
    expect(prompts).toHaveLength(1);
    expect(result.model).toBe(CHAT_MODEL);
    expect(result.cards.map((drafted) => drafted.card.question)).toEqual([card.question]);
    expect(result.rejected).toHaveLength(1);
  });

  it('reports an answer it cannot read', async () => {
    const api = createChatClaudeApi(() => Promise.resolve('No JSON here'));
    await expect(api.createMessage(request())).rejects.toMatchObject({ kind: 'invalid-response' });
  });

  it('does not ask once the request is cancelled', async () => {
    let asked = false;
    const api = createChatClaudeApi(() => {
      asked = true;
      return Promise.resolve('{}');
    });
    const error = await api
      .createMessage(request(), { signal: { aborted: true } })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ClaudeError);
    expect(asked).toBe(false);
  });
});
