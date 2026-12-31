import { useSyncExternalStore } from 'react'

export interface Store<T> { get: () => T; set: (change: Partial<T> | ((state: T) => Partial<T>)) => void; subscribe: (listener: () => void) => () => void }

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial
  const listeners = new Set<() => void>()
  return {
    get: () => state,
    set(change) {
      state = { ...state, ...(typeof change === 'function' ? change(state) : change) }
      listeners.forEach(listener => listener())
    },
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
  }
}

/** The selector must return a value that is stable between changes: a field, not a new array. */
export function useStore<T, S>(store: Store<T>, selector: (state: T) => S): S {
  return useSyncExternalStore(store.subscribe, () => selector(store.get()))
}
