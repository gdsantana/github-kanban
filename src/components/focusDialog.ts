import type { ObjectDirective } from 'vue'
const cleanups = new WeakMap<HTMLElement, () => void>()
export const focusDialog: ObjectDirective<HTMLElement, () => void> = {
  mounted(element, binding) {
    const previous = document.activeElement as HTMLElement | null
    const controls = () => [...element.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')]
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); binding.value(); return }
      if (event.key !== 'Tab') return
      const items = controls(), first = items[0], last = items.at(-1)
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    document.addEventListener('keydown', handler)
    queueMicrotask(() => controls()[0]?.focus())
    cleanups.set(element, () => { document.removeEventListener('keydown', handler); previous?.focus() })
  },
  unmounted(element) { cleanups.get(element)?.(); cleanups.delete(element) },
}
