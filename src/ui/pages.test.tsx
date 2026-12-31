import { Theme } from '@radix-ui/themes'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { emptyData, upsert } from '../store/data'
import { loadPreferences, preferences } from '../store/preferences'
import { session } from '../store/session'
import * as store from '../store/workspace'
import { issue, pull, repo } from '../test/fixtures'
import { BoardPage } from './BoardPage'
import { Dialogs } from './Dialogs'
import { IssuesPage, PullsPage } from './ListPages'
import { act } from '@testing-library/react'
import { closeDialog, openDialog, ui } from './state'

vi.mock('../store/workspace', async importOriginal => ({ ...await importOriginal<typeof store>(), closeIssue: vi.fn(), mergePull: vi.fn(async () => true), moveIssue: vi.fn(), linkPull: vi.fn(), createIssue: vi.fn(), createLabels: vi.fn() }))
const details = { methods: ['SQUASH' as const, 'REBASE' as const], defaultMethod: 'SQUASH' as const, labels: { ready: 'L_r', 'in-progress': 'L_p' } }
beforeEach(() => {
  vi.clearAllMocks(); closeDialog(); ui.set({ issueFilter: 'open' })
  session.set({ account: { id: 1, login: 'me', avatarUrl: '' } }); loadPreferences(1)
  const data = { ...upsert(emptyData, { issues: [issue({ pulls: [pull()] }), issue({ id: 'I_2', number: 2, title: 'Sem PR' }), issue({ id: 'I_3', number: 3, title: 'Do outro projeto', repo: 'me/site' })], pulls: [pull({ issues: [issue()] }), pull({ id: 'PR_2', number: 20, title: 'PR do site', repo: 'me/site' })] }), repos: [repo(), repo({ id: 'R_2', name: 'me/site' })], details: { 'me/app': details } }
  store.workspace.set({ base: data, data, ready: { repos: true, issues: true, pulls: true, closed: true }, checks: {} })
})
const show = (page: React.ReactNode) => { render(<Theme>{page}<Dialogs /></Theme>); return userEvent.setup({ pointerEventsCheck: 0 }) }

it('esconde um projeto das issues, e os PRs acompanham', async () => {
  const user = show(<><IssuesPage /><PullsPage /></>)
  expect(screen.getByText('Do outro projeto')).toBeTruthy(); expect(screen.getByText('PR do site')).toBeTruthy()
  await user.click(within(screen.getByRole('list', { name: 'Projetos nas issues' })).getByRole('checkbox', { name: 'site' }))
  expect(screen.queryByText('Do outro projeto')).toBeNull(); expect(screen.queryByText('PR do site')).toBeNull()
  await user.click(screen.getByRole('switch', { name: 'Mesmos projetos das issues' }))
  await user.click(within(screen.getByRole('list', { name: 'Projetos nos pull requests' })).getByRole('checkbox', { name: 'site' }))
  expect(screen.getByText('PR do site')).toBeTruthy(); expect(screen.queryByText('Do outro projeto')).toBeNull()
})
it('fecha uma issue direto na lista', async () => {
  const user = show(<IssuesPage />)
  await user.click(screen.getByRole('button', { name: 'Fechar issue #2' }))
  expect(store.closeIssue).toHaveBeenCalledWith(expect.objectContaining({ id: 'I_2' }), 'COMPLETED')
})
it('confirma o merge com o método escolhido e diz quais issues fecham', async () => {
  const user = show(<PullsPage />)
  await user.click(screen.getByRole('button', { name: 'Fazer merge do PR #10' }))
  const dialog = await screen.findByRole('dialog')
  expect(dialog.textContent).toContain('Também fecha #1 Acesso via VPN')
  await user.click(within(dialog).getByRole('radio', { name: 'Rebase' }))
  await user.click(within(dialog).getByRole('button', { name: 'Fazer merge' }))
  expect(store.mergePull).toHaveBeenCalledWith(expect.objectContaining({ id: 'PR_1' }), 'REBASE')
})
it('não deixa fazer merge com conflito', () => {
  store.workspace.set({ checks: { PR_1: { head: 'abc', mergeable: 'CONFLICTING', mergeState: 'DIRTY', ci: null } } })
  show(<PullsPage />)
  expect((screen.getByRole('button', { name: 'Fazer merge do PR #10' }) as HTMLButtonElement).disabled).toBe(true)
})
/** With the keyboard: jsdom has no layout, which the submenu needs to follow a pointer. */
async function moveTo(user: ReturnType<typeof userEvent.setup>, number: number, column: string) {
  screen.getByRole('button', { name: `Ações da issue #${number}` }).focus()
  await user.keyboard('{Enter}')
  expect((await screen.findByRole('menuitem', { name: 'Mover para' })) === document.activeElement).toBe(true)
  await user.keyboard('{ArrowRight}')
  const item = await screen.findByRole('menuitem', { name: column })
  while (document.activeElement !== item) await user.keyboard('{ArrowDown}')
  await user.keyboard('{Enter}')
}
it('move pelo menu, sem precisar arrastar', async () => {
  const user = show(<BoardPage />)
  await moveTo(user, 2, 'Ready')
  expect(store.moveIssue).toHaveBeenCalledWith(expect.objectContaining({ id: 'I_2' }), 'ready')
})
it('mover para In Review abre a escolha do PR do mesmo repositório', async () => {
  const user = show(<BoardPage />)
  await moveTo(user, 2, 'In Review')
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).queryByText(/PR do site/)).toBeNull()
  await user.click(within(dialog).getByRole('button', { name: 'Vincular #10' }))
  expect(store.linkPull).toHaveBeenCalledWith('I_2', 'PR_1'); expect(store.moveIssue).not.toHaveBeenCalled()
})
it('filtra o quadro por projeto e lembra a escolha', () => {
  preferences.set({ boardRepo: 'me/site' }); show(<BoardPage />)
  expect(screen.getByText('Do outro projeto')).toBeTruthy(); expect(screen.queryByText('Sem PR')).toBeNull()
})
it('pede nova confirmação se a branch receber commits com o merge aberto', async () => {
  const user = show(<PullsPage />)
  await user.click(screen.getByRole('button', { name: 'Fazer merge do PR #10' }))
  act(() => store.workspace.set(({ data }) => ({ data: upsert(data, { pulls: [pull({ headOid: 'def' })] }) })))
  await user.click(await screen.findByRole('button', { name: 'Já conferi os commits' }))
  expect(store.mergePull).not.toHaveBeenCalled()
  await user.click(await screen.findByRole('button', { name: 'Fazer merge' }))
  expect(store.mergePull).toHaveBeenCalledWith(expect.objectContaining({ headOid: 'def' }), 'SQUASH')
})
it('a issue nova nunca muda de repositório sozinha e o texto volta se ela for recusada', async () => {
  const user = show(null)
  act(() => openDialog({ type: 'new-issue' }))
  await user.type(await screen.findByLabelText('Título'), 'Segredo')
  act(() => store.workspace.set(({ data }) => ({ data: { ...data, repos: [repo({ id: 'R_2' }), repo({ id: 'R_3', name: 'me/site' })] } })))
  expect((screen.getByRole('button', { name: 'Criar issue' }) as HTMLButtonElement).disabled).toBe(true)
  act(() => store.workspace.set(({ data }) => ({ data: { ...data, repos: [repo()] } })))
  await user.click(screen.getByRole('button', { name: 'Criar issue' }))
  const [target, title, , restore] = vi.mocked(store.createIssue).mock.calls[0]!
  expect([target.name, title]).toEqual(['me/app', 'Segredo'])
  act(() => restore!()); expect((await screen.findByLabelText<HTMLInputElement>('Título')).value).toBe('Segredo')
})
it('fechar a criação de labels cancela o movimento e não mexe no diálogo seguinte', async () => {
  let created!: (ok: boolean) => void; vi.mocked(store.createLabels).mockReturnValue(new Promise(resolve => { created = resolve }))
  const user = show(null)
  act(() => openDialog({ type: 'labels', issueId: 'I_2', target: 'ready' }))
  await user.click(await screen.findByRole('button', { name: 'Criar labels e mover' }))
  act(() => openDialog({ type: 'new-issue' })); await act(async () => created(true))
  expect(ui.get().dialog?.type).toBe('new-issue'); expect(store.moveIssue).not.toHaveBeenCalled()
})
it('mantém o projeto salvo mesmo sem issues nele e avisa sobre labels conflitantes', () => {
  act(() => store.workspace.set(({ data }) => ({ data: upsert({ ...data, repos: [...data.repos, repo({ id: 'R_3', name: 'me/vazio' })] }, { issues: [issue({ id: 'I_2', number: 2, title: 'Sem PR', labels: ['status:ready', 'status:in-progress'].map(name => ({ id: name, name, color: 'ffffff' })) })] }) })))
  show(<BoardPage />); expect(screen.getByText('Labels conflitantes')).toBeTruthy()
  act(() => preferences.set({ boardRepo: 'me/vazio' })); expect(screen.queryByText('Sem PR')).toBeNull()
})
it('a lista de fechadas sem merge tira a issue que chegou a Done', () => {
  const closed = issue({ id: 'I_9', number: 9, title: 'Sem merge ainda', state: 'CLOSED' })
  act(() => store.workspace.set(({ data }) => ({ data: upsert(data, { issues: [closed] }) })))
  show(null); act(() => openDialog({ type: 'unlinked', issueIds: ['I_9'] })); expect(screen.getByText('Sem merge ainda')).toBeTruthy()
  act(() => store.workspace.set(({ data }) => ({ data: upsert(data, { issues: [{ ...closed, pulls: [pull({ state: 'MERGED', mergedAt: '2026-02-01T00:00:00Z' })] }] }) })))
  expect(screen.queryByText('Sem merge ainda')).toBeNull()
})
