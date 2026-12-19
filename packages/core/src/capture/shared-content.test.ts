import { describe, expect, it } from 'vitest';

import { CAPTURE_LIMITS } from './payload';
import { readSharedContent } from './shared-content';

describe('readSharedContent', () => {
  it('opens a shared link', () => {
    expect(
      readSharedContent([{ shareType: 'url', value: ' https://example.com/lesson ' }]),
    ).toEqual({
      kind: 'url',
      url: 'https://example.com/lesson',
    });
  });

  it('opens a link that follows a title, as browsers share it', () => {
    expect(
      readSharedContent([
        { shareType: 'text', value: 'Lesson 3: Routing\nhttps://example.com/l3' },
      ]),
    ).toEqual({ kind: 'url', url: 'https://example.com/l3' });
  });

  it('keeps a long text that ends with a link as text', () => {
    const text = `${'Notes about routing. '.repeat(20)}https://example.com/source`;
    expect(readSharedContent([{ shareType: 'text', value: text }])).toEqual({
      kind: 'text',
      text: text.trim(),
    });
  });

  it('does not open a link that is not on the web', () => {
    expect(readSharedContent([{ shareType: 'text', value: 'file:///sdcard/a.html' }])).toEqual({
      kind: 'text',
      text: 'file:///sdcard/a.html',
    });
  });

  it('cuts text to what one capture holds', () => {
    const result = readSharedContent([
      { shareType: 'text', value: 'a'.repeat(CAPTURE_LIMITS.maxCharsPerFrame + 10) },
    ]);
    expect(result.kind === 'text' && result.text.length).toBe(CAPTURE_LIMITS.maxCharsPerFrame);
  });

  it('takes no images or files', () => {
    expect(
      readSharedContent([{ shareType: 'image', value: 'content://x', mimeType: 'image/png' }]),
    ).toEqual({ kind: 'none', reason: 'unsupported' });
    expect(readSharedContent([])).toEqual({ kind: 'none', reason: 'empty' });
  });
});
