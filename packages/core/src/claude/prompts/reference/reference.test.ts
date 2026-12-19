// Regression tests for the drafting prompt. They run offline: the request of each reference case
// is compared with the stored one, and a stored answer is replayed through the same code the apps
// use. See README.md in this folder.
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { capturedPageSchema } from '../../../capture/capture';
import { createFakeClaudeApi } from '../../../testing/fake-claude';
import { buildDraftRequest, draftCards, DRAFT_MODELS } from '../../draft';
import { PROMPT_VERSION } from '../index';
import { REFERENCE_CASES } from './cases';
import { storedAnswerSchema, toMessageResponse } from './stored-answer';

const read = (relative: string): unknown =>
  JSON.parse(readFileSync(new URL(relative, import.meta.url), 'utf8'));

describe.each(REFERENCE_CASES)('reference case "$name"', (reference) => {
  const capture = capturedPageSchema.parse(read(`./pages/${reference.page}`));
  const input = { capture, profile: reference.profile, settings: reference.settings };

  it('builds the stored request, byte for byte', async () => {
    const { request } = buildDraftRequest(input);
    await expect(`${JSON.stringify(request, null, 2)}\n`).toMatchFileSnapshot(
      `./requests/${PROMPT_VERSION}/${reference.name}.json`,
    );
  });

  it('turns the stored answer into cards that meet what the case expects', async () => {
    const stored = storedAnswerSchema.parse(
      read(`./answers/${PROMPT_VERSION}/${reference.name}.json`),
    );
    if (stored.origin === 'recorded') {
      expect(stored.promptVersion).toBe(PROMPT_VERSION);
      expect(stored.recordedAt).toBeTruthy();
    }
    const fake = createFakeClaudeApi([toMessageResponse(stored)]);
    const result = await draftCards(fake.api, input);

    expect(result.rejected).toEqual([]);
    expect(result.cards.length).toBeGreaterThanOrEqual(reference.expected.minCards);
    expect(result.cards.length).toBeLessThanOrEqual(reference.settings.cardCount);
    const found = result.cards.filter((drafted) => drafted.excerptFound).length;
    expect(found / result.cards.length).toBeGreaterThanOrEqual(reference.expected.minExcerptsFound);
    for (const { card } of result.cards) {
      expect(card.options).toHaveLength(reference.settings.optionsPerCard);
      expect(card.correctOptionIds).toHaveLength(1);
    }
    if (reference.expected.tagsDomains) {
      // Tags are saved in lower case, domains included.
      const domains = (reference.profile.examDomains ?? []).map((name) => name.toLowerCase());
      for (const { card } of result.cards) expect(domains).toContain(card.tags[0]);
    }
    const hidden = reference.expected.usesHiddenContent;
    if (hidden) {
      const answerSides = result.cards.map(({ card }) => {
        const correct = card.options.find((option) => option.id === card.correctOptionIds[0]);
        return `${correct?.text ?? ''}\n${card.explanation}\n${card.source.excerpt}`;
      });
      expect(answerSides.some((text) => hidden.test(text))).toBe(true);
    }
    if (!stored.response.fallbackUsed) {
      expect(DRAFT_MODELS as readonly string[]).toContain(result.model);
    }
  });
});
