// The smallest state container the two apps can share: a value, and a way to hear about changes.
// It has the shape React's `useSyncExternalStore` expects, and depends on no UI framework.

export interface ReadableStore<State> {
  // Declared as properties, not methods: both can be passed around on their own, as
  // `useSyncExternalStore(store.subscribe, store.getState)` does.
  /** The current state. The same object is returned until the state changes. */
  getState: () => State;
  /** Calls `listener` after every change. Returns a function that stops the calls. */
  subscribe: (listener: (state: State) => void) => () => void;
}

export interface WritableStore<State> extends ReadableStore<State> {
  set: (next: State) => void;
}

export function createStore<State>(initial: State): WritableStore<State> {
  let state = initial;
  const listeners = new Set<(state: State) => void>();
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(next) {
      state = next;
      for (const listener of [...listeners]) listener(state);
    },
  };
}
