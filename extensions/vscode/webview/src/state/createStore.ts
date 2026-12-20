import { useSyncExternalStore } from 'react';

export interface Store<T> {
  getState(): T;
  setState(partial: Partial<T> | ((state: T) => Partial<T>)): void;
  subscribe(listener: () => void): () => void;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();

  return {
    getState: () => state,
    setState(partial) {
      const nextPatch = typeof partial === 'function' ? partial(state) : partial;
      let changed = false;
      for (const k of Object.keys(nextPatch) as Array<keyof T>) {
        if (!Object.is(state[k], nextPatch[k])) {
          changed = true;
          break;
        }
      }
      if (!changed) return;
      state = { ...state, ...nextPatch };
      for (const l of listeners) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function useStoreSelector<T extends object, S>(
  store: Store<T>,
  selector: (state: T) => S,
): S {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getState()),
    () => selector(store.getState()),
  );
}
