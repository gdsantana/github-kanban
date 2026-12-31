import { Theme } from '@radix-ui/themes'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { emptyData, upsert } from '../store/data'
import { loadPreferences, preferences } from '../store/preferences'
import { session } from '../store/session'
import * as store from '../store/workspace'
import { issue, pull, repo } from '../test/fixtures'
import { BoardPage } from './BoardPage'
import { Dialogs } from './Dialogs'
import { Shell } from './Shell'
import { SummaryPage } from './SummaryPage'
import { closeDialog, openDialog, ui } from './state'

vi.mock('../store/workspace', async importOriginal => ({ ...await importOriginal<typeof store>(), moveIssue: vi.fn() }))
// A phone: every query about small or touch screens matches.
vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))

const check = (head: string, change = {}) => ({ head, mergeable: 'MERGEABLE' as const, mergeState: 'CLEAN', ci: 'SUCCESS' as const, ...change })
beforeEach(() => {
  vi.clearAllMocks(); closeDialog(); ui.set({ route: '/kanban', summaryRepo: 'all' })
  session.set({ account: { id: 1, login: 'me', avatarUrl: '' } }); loadPreferences(1)
  const pulls = [pull(), pull({ id: 'PR_2', number: 20, title: 'PR do site', repo: 'me/site' }), pull({ id: 'PR_3', number: 30, title: 'PR em rascunho', isDraft: true })]
  const data = { ...upsert(emptyData, { issues: [issue({ pulls: [pulls[0]!] }), issue({ id: 'I_2', number: 2, title: 'Sem PR' }), issue({ id: 'I_3', number: 3, title: 'Do outro projeto', repo: 'me/site' }), issue({ id: 'I_4', number: 4, title: 'Sem merge', state: 'CLOSED' })], pulls }), repos: [repo(), repo({ id: 'R_2', name: 'me/site' })], details: { 'me/app': { methods: ['SQUASH' as const], defaultMethod: 'SQUASH' as const, labels: { ready: 'L_r' } } } }
  store.workspace.set({ base: data, data, ready: { repos: true, issues: true, pulls: true, closed: true }, checks: { PR_1: check('abc'), PR_2: check('abc', { mergeable: 'CONFLICTING' }) } })
})
const show = (page: React.ReactNode) => { render(<Theme>{page}<Dialogs /></Theme>); return userEvent.setup({ pointerEventsCheck: 0 }) }
const group = (name: string) => within(screen.getByRole('region', { name }))

it('a navegação vem depois do conteúdo e inclui o Resumo', () => {
  show(<Shell><p>Conteúdo</p></Shell>)
  const nav = screen.getByRole('navigation', { name: 'Seções' })
  expect(screen.getByRole('main').compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(within(nav).getAllByRole('link').map(link => link.getAttribute('href'))).toEqual(['#/kanban', '#/issues', '#/pulls', '#/resumo'])
})
it('move com um toque, sem submenu', async () => {
  const user = show(<BoardPage />)
  await user.click(screen.getByRole('button', { name: 'Ações da issue #2' }))
  await user.click(await screen.findByRole('menuitem', { name: 'Ready' }))
  expect(store.moveIssue).toHaveBeenCalledWith(expect.objectContaining({ id: 'I_2' }), 'ready')
})
it('a barra de etapas tem as contagens e as fechadas sem merge ficam em Done', () => {
  show(<BoardPage />)
  const stages = within(screen.getByRole('navigation', { name: 'Etapas' })).getAllByRole('button')
  expect(stages.map(stage => stage.textContent)).toEqual(['2Backlog', '0Ready', '0In Progress', '1In Review', '0Done'])
  expect(group('Done').getByRole('button', { name: '1 fechada sem merge' })).toBeTruthy()
})
it('o Resumo separa os PRs pelo que falta e mostra os cards por etapa', () => {
  show(<SummaryPage />)
  expect(group('Precisam de atenção').getByText('PR do site')).toBeTruthy()
  expect(group('Prontos para merge').getByText('Abre a VPN', { selector: '.row-title a' })).toBeTruthy()
  expect(group('Aguardando').getByText('PR em rascunho')).toBeTruthy()
  expect(group('In Review').getByText('Acesso via VPN')).toBeTruthy()
  expect(group('Backlog').getAllByRole('listitem')).toHaveLength(2)
  expect(screen.queryByText('Sem merge')).toBeNull()
})
it('checks de um commit antigo não deixam o PR pronto para merge', () => {
  act(() => store.workspace.set({ checks: { PR_1: check('antigo') } })); show(<SummaryPage />)
  expect(screen.queryByRole('region', { name: 'Prontos para merge' })).toBeNull()
})
it('tocar em um projeto filtra PRs e cards; tocar de novo volta para todos', async () => {
  const user = show(<SummaryPage />), site = screen.getByRole('button', { name: /^site/ })
  expect(site.textContent).toContain('1 issue, 1 PR')
  await user.click(site)
  expect(screen.queryByText('Sem PR')).toBeNull(); expect(screen.getByText('Do outro projeto')).toBeTruthy(); expect(screen.getByText('PR do site')).toBeTruthy()
  await user.click(site); expect(screen.getByText('Sem PR')).toBeTruthy()
})
it('mostra o dono quando dois projetos têm o mesmo nome', () => {
  act(() => store.workspace.set(({ data }) => ({ data: upsert({ ...data, repos: [...data.repos, repo({ id: 'R_3', name: 'org/site' })] }, { issues: [issue({ id: 'I_5', number: 5, repo: 'org/site' })] }) })))
  show(<SummaryPage />)
  expect(screen.getByRole('button', { name: /^me\/site/ })).toBeTruthy(); expect(screen.getByRole('button', { name: /^org\/site/ })).toBeTruthy(); expect(screen.getByRole('button', { name: /^app/ })).toBeTruthy()
})
it('o Resumo segue os projetos escolhidos no quadro e nos PRs', () => {
  preferences.set({ board: { base: 'all', except: ['me/site'] } }); show(<SummaryPage />)
  expect(screen.queryByText('Do outro projeto')).toBeNull(); expect(screen.getByText('PR do site')).toBeTruthy()
})
it('abrir um diálogo não abre o teclado', async () => {
  show(null); act(() => openDialog({ type: 'link-issue', issueId: 'I_2' }))
  expect(document.activeElement).toBe(await screen.findByRole('dialog'))
})
