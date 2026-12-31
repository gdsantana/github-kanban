import { createStore } from './createStore'

export interface Toast { id: number; tone: 'success' | 'error'; text: string; action?: { label: string; run: () => void } }
export const toasts = createStore<{ items: Toast[] }>({ items: [] })
let next = 1
export function notify(tone: Toast['tone'], text: string, action?: Toast['action']) {
  const toast: Toast = { id: next++, tone, text, ...(action ? { action } : {}) }
  toasts.set(({ items }) => ({ items: [...items, toast].slice(-3) }))
  return toast.id
}
export const dismiss = (id: number) => toasts.set(({ items }) => ({ items: items.filter(toast => toast.id !== id) }))
