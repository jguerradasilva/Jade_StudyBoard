// Records real answers for the reference cases. It calls the Claude API with your own key and
// costs tokens, so it is not part of `pnpm test`: run `pnpm --filter @jade/core record:reference`.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { capturedPageSchema } from '../../../capture/capture';
import type { ClaudeApi, MessageResponse } from '../../api';
import { parseAnswer } from '../../check';
import { draftCards } from '../../draft';
import { createSdkClaudeApi } from '../../sdk';
import { PROMPT_VERSION } from '../index';
import { REFERENCE_CASES } from './cases';
import type { StoredAnswer } from './stored-answer';

const apiKey = process.env.ANTHROPIC_API_KEY ?? '';

describe.skipIf(!apiKey)('record reference answers', () => {
  it.each(REFERENCE_CASES)(
    'records "$name"',
    async (reference) => {
      const real = createSdkClaudeApi({ apiKey });
      let last: MessageResponse | null = null;
      const recording: ClaudeApi = {
        async createMessage(request, options) {
          last = await real.createMessage(request, options);
          return last;
        },
        checkKey: (options) => real.checkKey(options),
      };
      const capture = capturedPageSchema.parse(
        JSON.parse(readFileSync(new URL(`./pages/${reference.page}`, import.meta.url), 'utf8')),
      );
      const result = await draftCards(recording, {
        capture,
        profile: reference.profile,
        settings: reference.settings,
      });
      const response = last as MessageResponse | null;
      const cards = response ? parseAnswer(response.text) : null;
      if (!response || !cards) throw new Error('no answer to record');

      const stored: StoredAnswer = {
        origin: 'recorded',
        promptVersion: PROMPT_VERSION,
        recordedAt: new Date().toISOString(),
        response: {
          model: response.model,
          stopReason: response.stopReason,
          refusalCategory: response.refusalCategory,
          fallbackUsed: response.fallbackUsed,
          usage: response.usage,
          cards: cards as Record<string, unknown>[],
        },
      };
      const target = new URL(`./answers/${PROMPT_VERSION}/${reference.name}.json`, import.meta.url);
      writeFileSync(fileURLToPath(target), `${JSON.stringify(stored, null, 2)}\n`);
      expect(result.cards.length).toBeGreaterThan(0);
    },
    10 * 60 * 1000,
  );
});
