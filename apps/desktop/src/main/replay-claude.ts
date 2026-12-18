// A stand-in for the Claude API that answers from a file, so the end-to-end tests can draft
// cards without the network and without a real key. It is wired in only when the app is not
// packaged and the test sets JADE_E2E_CLAUDE_REPLAY (see index.ts).
import { readFileSync, writeFileSync } from 'node:fs';

import { ClaudeError, type ClaudeApi, type MessageRequest, type MessageResponse } from '@jade/core';

/**
 * `file` holds `{ "answers": MessageResponse[] }`, given in order. What the app asked for is
 * written to `<file>.log.json` (`{ keyChecks, requests }`), so a test can see that this stand-in
 * answered and what would have been sent.
 */
export function createReplayClaudeApi(file: string): ClaudeApi {
  const log = (): { keyChecks: number; requests: MessageRequest[] } => {
    try {
      return JSON.parse(readFileSync(`${file}.log.json`, 'utf8')) as ReturnType<typeof log>;
    } catch {
      return { keyChecks: 0, requests: [] };
    }
  };
  const write = (next: ReturnType<typeof log>) => {
    writeFileSync(`${file}.log.json`, JSON.stringify(next));
  };
  return {
    createMessage: (request) => {
      const before = log();
      write({ ...before, requests: [...before.requests, request] });
      const { answers } = JSON.parse(readFileSync(file, 'utf8')) as { answers: MessageResponse[] };
      const answer = answers[before.requests.length];
      return answer ? Promise.resolve(answer) : Promise.reject(new ClaudeError('unavailable'));
    },
    checkKey: () => {
      const before = log();
      write({ ...before, keyChecks: before.keyChecks + 1 });
      return Promise.resolve();
    },
  };
}
