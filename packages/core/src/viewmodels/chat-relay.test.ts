import { describe, expect, it } from 'vitest';

import { ClaudeError } from '../claude/errors';
import { CHAT_ANSWER_UNREADABLE, createChatRelayQueue } from './chat-relay';

const prompt = { text: 'Draft cards', leftOutImages: 0, answerSchema: { required: ['cards'] } };

describe('createChatRelayQueue', () => {
  it('shows the prompt and hands over a readable answer', async () => {
    const queue = createChatRelayQueue();
    const answer = queue.relay(prompt, {});
    expect(queue.getState().pending).toMatchObject({ text: 'Draft cards', leftOutImages: 0 });
    expect(queue.answer('```json\n{"cards": []}\n```')).toEqual({ ok: true });
    await expect(answer).resolves.toContain('"cards"');
    expect(queue.getState().pending).toBeNull();
  });

  it('keeps the prompt when the paste is not the asked JSON', () => {
    const queue = createChatRelayQueue();
    void queue.relay(prompt, {});
    expect(queue.answer('Sure! What topic?')).toEqual({
      ok: false,
      message: CHAT_ANSWER_UNREADABLE,
    });
    expect(queue.getState().pending).not.toBeNull();
  });

  it('ends the request as cancelled', async () => {
    const queue = createChatRelayQueue();
    const answer = queue.relay(prompt, {});
    queue.cancel();
    await expect(answer).rejects.toBeInstanceOf(ClaudeError);
    await expect(answer).rejects.toMatchObject({ kind: 'cancelled' });
    expect(queue.getState().pending).toBeNull();
    expect(queue.answer('{"cards": []}')).toMatchObject({ ok: false });
  });

  it('gives each prompt its own id', async () => {
    const queue = createChatRelayQueue();
    const first = queue.relay(prompt, {});
    const firstId = queue.getState().pending?.id;
    const second = queue.relay(prompt, {});
    await expect(first).rejects.toMatchObject({ kind: 'cancelled' });
    expect(queue.getState().pending?.id).not.toBe(firstId);
    queue.cancel();
    await expect(second).rejects.toMatchObject({ kind: 'cancelled' });
  });
});
