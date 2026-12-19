// What another app shared, waiting for the New import screen to take it (F18). In memory only.
import type { SharedContent } from '@jade/core';

type Waiting = Exclude<SharedContent, { kind: 'none' }>;

let waiting: Waiting | null = null;
const listeners = new Set<() => void>();

export function holdShared(content: Waiting): void {
  waiting = content;
  for (const listener of listeners) listener();
}

/** Hands over what was shared, once. */
export function takeShared(): Waiting | null {
  const content = waiting;
  waiting = null;
  return content;
}

export function onShared(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
