// @vitest-environment jsdom
import { createApp, h, nextTick } from 'vue'
import PrimeVue from 'primevue/config'
import { afterEach, expect, it, vi } from 'vitest'
import IssueCard from './IssueCard.vue'
import type { Issue } from '../domain/kanban'

const issue: Issue = { id: 'owner/repo#35', repo: 'owner/repo', number: 35, title: 'Acesso via VPN', url: 'https://github.com/owner/repo/issues/35', state: 'OPEN', labels: ['bug'], prs: [] }
const cleanups: (() => void)[] = []
afterEach(() => { cleanups.splice(0).forEach(cleanup => cleanup()); document.body.innerHTML = '' })
function mount(disabled = false) {
  const move = vi.fn(), close = vi.fn(), root = document.createElement('div')
  document.body.append(root)
  const app = createApp({ render: () => h(IssueCard, { issue, color: '#db6d28', disabled, onMove: move, onClose: close }) })
  app.use(PrimeVue, { unstyled: true }); app.mount(root); cleanups.push(() => app.unmount())
  return { root, move, close }
}
it('usa ações por ícone com nomes acessíveis e mantém a cor customizada', () => {
  const { root, close } = mount()
  expect((root.querySelector('article') as HTMLElement).style.getPropertyValue('--repo-color')).toBe('#db6d28')
  const button = root.querySelector<HTMLButtonElement>('[aria-label="Fechar issue 35"]')!
  expect(button.querySelector('svg')).not.toBeNull()
  expect(button.textContent).toBe('')
  button.click(); expect(close).toHaveBeenCalledWith(issue)
})
it('abre destinos a partir do ícone e emite a transição escolhida', async () => {
  const { root, move } = mount()
  root.querySelector<HTMLButtonElement>('[aria-label="Mover issue 35 para outra coluna"]')!.click()
  await nextTick(); await nextTick()
  const ready = [...document.querySelectorAll<HTMLButtonElement>('.issue-move-options button')].find(button => button.textContent === 'Ready')!
  expect(ready).toBeDefined(); ready.click()
  expect(move).toHaveBeenCalledWith(issue, 'ready')
})
it('bloqueia ambas as ações durante sincronização ou mutação', () => {
  const { root, close, move } = mount(true)
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('.card-actions > button')]
  expect(buttons).toHaveLength(2)
  buttons.forEach(button => { expect(button.disabled).toBe(true); button.click() })
  expect(close).not.toHaveBeenCalled(); expect(move).not.toHaveBeenCalled()
})
