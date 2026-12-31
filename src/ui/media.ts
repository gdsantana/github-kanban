import { useSyncExternalStore } from 'react'

/* The same widths as in app.css. */
/** One column of the board at a time, with the navigation at the bottom. */
export const phone = '(max-width: 720px)'
/** Phones and tablets: no room for the list of projects beside the items. */
export const compact = '(max-width: 1080px)'
export const touch = '(pointer: coarse), (max-width: 720px)'

const lists = new Map<string, MediaQueryList>()
function match(query: string) {
  let list = lists.get(query)
  if (!list && typeof matchMedia === 'function') lists.set(query, list = matchMedia(query))
  return list
}
/** Keeps the focus on what opened instead of its first field, which would bring the keyboard over it. */
export function focusWithoutKeyboard(event: Event) {
  if (!match(touch)?.matches) return
  event.preventDefault();
  (event.currentTarget as HTMLElement).focus()
}
/** Only for what has to change in the DOM. Sizes and positions belong in the CSS. */
export const useMedia = (query: string) => useSyncExternalStore(listener => {
  const list = match(query)
  list?.addEventListener('change', listener)
  return () => list?.removeEventListener('change', listener)
}, () => match(query)?.matches ?? false)
