import { beforeEach, expect, it, vi } from 'vitest'
import * as api from '../github/api'
import { GitHubError } from '../github/client'
import type { Issue } from '../domain/model'
import { issue, pull, repo } from '../test/fixtures'
import { readSnapshot, writeSnapshot } from './cache'
import { emptyData, upsert } from './data'
import { preferences, loadPreferences } from './preferences'
import { session } from './session'
import { toasts } from './toasts'
import * as store from './workspace'

vi.mock('../github/api', async importOriginal => {
  const actual = await importOriginal<typeof api>()
  return { ...actual, ...Object.fromEntries(Object.entries(actual).filter(([name, value]) => typeof value === 'function' && !['searchAll', 'parseIssue', 'parsePull'].includes(name)).map(([name]) => [name, vi.fn()])) }
})
const mocked = vi.mocked(api)
const { workspace } = store
const details = { methods: ['SQUASH' as const], defaultMethod: 'SQUASH' as const, labels: { backlog: 'L_b', ready: 'L_r', 'in-progress': 'L_p' } }
const label = (id: string, name: string) => ({ id, name, color: 'ffffff' })
const page = <T,>(items: T[]) => ({ items, cursor: null, denied: false, total: items.length })
function deferred<T>() { let resolve!: (value: T) => void, reject!: (error: unknown) => void; const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail }); return { promise, resolve, reject } }
const seed = (items: Parameters<typeof upsert>[1]) => { const data = { ...upsert(emptyData, items), repos: [repo()], details: { 'me/app': details } }; workspace.set({ base: data, data }) }
const shown = (id = 'I_1') => workspace.get().data.issues[id]

beforeEach(() => {
  vi.resetAllMocks()
  store.resetWorkspace(); toasts.set({ items: [] })
  session.set({ account: { id: 1, login: 'me', avatarUrl: '' }, remembered: false })
  loadPreferences(1)
  mocked.searchIssues.mockResolvedValue(page([])); mocked.searchPulls.mockResolvedValue(page([])); mocked.fetchRepos.mockResolvedValue([repo()]); mocked.fetchDetails.mockResolvedValue({}); mocked.fetchChecks.mockResolvedValue({}); mocked.fetchItems.mockResolvedValue({ issues: [], pulls: [] })
})

it('mostra o movimento antes de o GitHub responder e preserva as outras labels', async () => {
  seed({ issues: [issue({ labels: [label('L_bug', 'bug'), label('L_b', 'status:backlog')] })] })
  const answer = deferred<Issue>(); mocked.addLabels.mockResolvedValue(issue()); mocked.removeLabels.mockReturnValue(answer.promise)
  const done = store.moveIssue(shown()!, 'ready')
  expect(shown()!.labels.map(item => item.name)).toEqual(['bug', 'status:ready'])
  expect(workspace.get().base.issues.I_1!.labels[1]!.name).toBe('status:backlog')
  answer.resolve(issue({ labels: [label('L_bug', 'bug'), label('L_r', 'status:ready')] }))
  expect(await done).toBe(true)
  expect(mocked.addLabels).toHaveBeenCalledWith('I_1', ['L_r']); expect(mocked.removeLabels).toHaveBeenCalledWith('I_1', ['L_b'])
  expect(workspace.get().pending).toEqual([])
})
it('desfaz só a ação recusada e explica o motivo', async () => {
  seed({ issues: [issue(), issue({ id: 'I_2', number: 2 })] })
  const refused = deferred<Issue>()
  mocked.closeIssue.mockImplementation(id => id === 'I_1' ? refused.promise : Promise.resolve(issue({ id: 'I_2', number: 2, state: 'CLOSED' })))
  mocked.fetchItems.mockResolvedValue({ issues: [issue({ title: 'Título atual' })], pulls: [] })
  const first = store.closeIssue(shown()!, 'COMPLETED'), second = store.closeIssue(shown('I_2')!, 'COMPLETED')
  expect([shown()!.state, shown('I_2')!.state]).toEqual(['CLOSED', 'CLOSED'])
  await second; refused.reject(new GitHubError(422, 'O GitHub recusou: bloqueada'))
  expect(await first).toBe(false)
  expect([shown()!.state, shown('I_2')!.state]).toEqual(['OPEN', 'CLOSED'])
  expect(toasts.get().items.map(item => item.text)).toEqual(['#2 fechada.', '#1 continua aberta. O GitHub recusou: bloqueada'])
  await vi.waitFor(() => expect(shown()!.title).toBe('Título atual'))
})
it('envia as ações da mesma issue em ordem', async () => {
  seed({ issues: [issue()] })
  const first = deferred<Issue>()
  mocked.addLabels.mockReturnValueOnce(first.promise).mockResolvedValueOnce(issue()); mocked.removeLabels.mockResolvedValue(issue({ labels: [label('L_p', 'status:in-progress')] }))
  const a = store.moveIssue(shown()!, 'ready'), b = store.moveIssue(shown()!, 'in-progress')
  expect(shown()!.labels.map(item => item.name)).toEqual(['status:in-progress'])
  await vi.waitFor(() => expect(mocked.addLabels).toHaveBeenCalledTimes(1))
  first.resolve(issue({ labels: [label('L_r', 'status:ready')] })); await a; await b
  // The second move removes the label that the first one added.
  expect(mocked.addLabels).toHaveBeenLastCalledWith('I_1', ['L_p']); expect(mocked.removeLabels).toHaveBeenCalledWith('I_1', ['L_r'])
})
it('não tira a etapa atual se o GitHub recusar a nova', async () => {
  seed({ issues: [issue({ labels: [label('L_r', 'status:ready')] })] })
  mocked.addLabels.mockRejectedValue(new GitHubError(404, 'label apagada')); mocked.fetchItems.mockRejectedValue(new Error('offline'))
  expect(await store.moveIssue(shown()!, 'in-progress')).toBe(false)
  expect(mocked.removeLabels).not.toHaveBeenCalled(); expect(shown()!.labels[0]!.name).toBe('status:ready')
})
it('o movimento seguinte conhece a label que um movimento incompleto deixou', async () => {
  const ready = label('L_r', 'status:ready'), progress = label('L_p', 'status:in-progress')
  seed({ issues: [issue({ labels: [ready] })] }); mocked.fetchItems.mockReturnValue(new Promise(() => {}))
  mocked.addLabels.mockResolvedValueOnce(issue({ labels: [ready, progress] })).mockResolvedValueOnce(issue({ labels: [ready, progress, label('L_b', 'status:backlog')] }))
  mocked.removeLabels.mockRejectedValueOnce(new GitHubError(502, 'falhou')).mockResolvedValueOnce(issue({ labels: [label('L_b', 'status:backlog')] }))
  const first = store.moveIssue(shown()!, 'in-progress'), second = store.moveIssue(shown()!, 'backlog')
  expect([await first, await second]).toEqual([false, true])
  expect(mocked.removeLabels).toHaveBeenLastCalledWith('I_1', ['L_r', 'L_p'])
})
it('uma ação na issue espera o merge quando o desvínculo foi recusado', async () => {
  seed({ issues: [issue({ pulls: [pull()] })], pulls: [pull({ issues: [issue()] })] })
  const unlinking = deferred<Awaited<ReturnType<typeof api.unlinkPull>>>(), merging = deferred<ReturnType<typeof pull>>()
  mocked.unlinkPull.mockReturnValue(unlinking.promise); mocked.mergePull.mockReturnValue(merging.promise); mocked.fetchItems.mockReturnValue(new Promise(() => {}))
  mocked.closeIssue.mockResolvedValue(issue({ state: 'CLOSED', stateReason: 'NOT_PLANNED' }))
  const unlink = store.unlinkPull('I_1', 'PR_1'), merge = store.mergePull(workspace.get().data.pulls.PR_1!, 'SQUASH'), close = store.closeIssue(shown()!, 'NOT_PLANNED')
  unlinking.reject(new GitHubError(422, 'não')); await unlink
  await vi.waitFor(() => expect(mocked.mergePull).toHaveBeenCalled()); expect(mocked.closeIssue).not.toHaveBeenCalled()
  merging.resolve(pull({ state: 'MERGED', mergedAt: '2026-02-01T00:00:00Z' })); await merge; await close
  expect(shown()!.stateReason).toBe('NOT_PLANNED')
})
it('uma ação interrompida não continua com o token da próxima conta', async () => {
  seed({ issues: [issue()] })
  const data = { ...workspace.get().base, details: {} }; workspace.set({ base: data, data })
  const answer = deferred<Record<string, typeof details>>(); mocked.fetchDetails.mockReturnValue(answer.promise)
  const moving = store.moveIssue(shown()!, 'ready')
  await vi.waitFor(() => expect(mocked.fetchDetails).toHaveBeenCalled())
  store.resetWorkspace(); answer.resolve({ 'me/app': details })
  expect(await moving).toBe(false); expect(mocked.addLabels).not.toHaveBeenCalled(); expect(workspace.get().base.details).toEqual({})
})
it('os avisos com ações somem junto com a sessão', async () => {
  seed({ issues: [issue()] }); mocked.closeIssue.mockResolvedValue(issue({ state: 'CLOSED' }))
  await store.closeIssue(shown()!, 'COMPLETED'); expect(toasts.get().items).toHaveLength(1)
  store.resetWorkspace(); expect(toasts.get().items).toEqual([])
})
it('a releitura depois de uma falha não desfaz uma ação confirmada depois dela', async () => {
  seed({ issues: [issue()] })
  const reread = deferred<{ issues: Issue[]; pulls: [] }>(); mocked.fetchItems.mockReturnValue(reread.promise)
  mocked.closeIssue.mockRejectedValueOnce(new GitHubError(422, 'não')).mockResolvedValueOnce(issue({ state: 'CLOSED' }))
  await store.closeIssue(shown()!, 'COMPLETED'); await new Promise(resolve => setTimeout(resolve, 2))
  await store.closeIssue(shown()!, 'COMPLETED')
  reread.resolve({ issues: [issue()], pulls: [] }); await new Promise(resolve => setTimeout(resolve, 5))
  expect(shown()!.state).toBe('CLOSED')
})
it('uma issue lida antes não traz de volta o estado antigo do PR vinculado', async () => {
  seed({ issues: [issue({ pulls: [pull()] })], pulls: [pull({ issues: [issue()] })] })
  const answer = deferred<ReturnType<typeof page<Issue>>>()
  mocked.searchIssues.mockImplementation(text => text.startsWith('is:open') ? answer.promise : Promise.resolve(page([])))
  mocked.searchPulls.mockResolvedValue(page([pull({ issues: [issue()] })]))
  const syncing = store.sync('full'); await new Promise(resolve => setTimeout(resolve, 2))
  mocked.closePull.mockResolvedValue(pull({ state: 'CLOSED', issues: [issue()] })); await store.closePull(workspace.get().data.pulls.PR_1!)
  answer.resolve(page([issue({ pulls: [pull()] })])); await syncing
  expect(shown()!.pulls[0]!.state).toBe('CLOSED')
})
it('um merge depois de um vínculo recusado não fecha a issue', async () => {
  seed({ issues: [issue()], pulls: [pull()] })
  const linking = deferred<Issue>(); mocked.linkPull.mockReturnValue(linking.promise); mocked.fetchItems.mockReturnValue(new Promise(() => {}))
  mocked.mergePull.mockResolvedValue(pull({ state: 'MERGED', mergedAt: '2026-02-01T00:00:00Z' }))
  const link = store.linkPull('I_1', 'PR_1'), merge = store.mergePull(workspace.get().data.pulls.PR_1!, 'SQUASH')
  expect(shown()!.state).toBe('CLOSED')
  linking.reject(new GitHubError(422, 'não')); await link; expect(await merge).toBe(true)
  expect(shown()!.state).toBe('OPEN'); expect(toasts.get().items.at(-1)!.text).toBe('Merge do PR #10 feito.')
})
it('sem resposta do GitHub, não afirma que a ação falhou e deixa recuperar o texto', async () => {
  seed({}); mocked.createIssue.mockRejectedValue(new GitHubError(0, 'Sem resposta do GitHub.'))
  const restore = vi.fn(); await store.createIssue(repo(), 'Nova', 'texto longo', restore)
  const [toast] = toasts.get().items; expect(toast!.text).toContain('pode não ter sido feita'); toast!.action!.run(); expect(restore).toHaveBeenCalled()
})
it('uma sincronização que já estava a caminho não desfaz a ação confirmada', async () => {
  seed({ issues: [issue()] })
  const answer = deferred<ReturnType<typeof page<Issue>>>()
  mocked.searchIssues.mockImplementation(text => text.startsWith('is:open') ? answer.promise : Promise.resolve(page([])))
  const syncing = store.sync('full')
  await new Promise(resolve => setTimeout(resolve, 2))
  mocked.closeIssue.mockResolvedValue(issue({ state: 'CLOSED', updatedAt: '2026-02-01T00:00:00Z' }))
  await store.closeIssue(shown()!, 'COMPLETED')
  answer.resolve(page([issue()])); await syncing
  expect(shown()!.state).toBe('CLOSED')
})
it('o merge marca o PR e fecha as issues vinculadas na mesma hora', async () => {
  const linked = pull({ issues: [issue()] })
  seed({ issues: [issue({ pulls: [pull()] })], pulls: [linked] })
  const answer = deferred<typeof linked>(); mocked.mergePull.mockReturnValue(answer.promise)
  const done = store.mergePull(linked, 'SQUASH')
  expect(shown()).toMatchObject({ state: 'CLOSED', pulls: [{ state: 'MERGED' }] })
  // GitHub still reports the issue as open in the answer to the merge.
  answer.resolve({ ...linked, state: 'MERGED', mergedAt: '2026-02-01T00:00:00Z' }); await done
  expect(shown()).toMatchObject({ state: 'CLOSED', pulls: [{ state: 'MERGED', mergedAt: '2026-02-01T00:00:00Z' }] })
})
it('um merge recusado reabre tudo na tela', async () => {
  const linked = pull({ issues: [issue()] })
  seed({ issues: [issue({ pulls: [pull()] })], pulls: [linked] })
  mocked.mergePull.mockRejectedValue(new GitHubError(422, 'conflito'))
  mocked.fetchItems.mockRejectedValue(new Error('offline'))
  expect(await store.mergePull(linked, 'SQUASH')).toBe(false)
  expect(shown()).toMatchObject({ state: 'OPEN', pulls: [{ state: 'OPEN' }] })
})
it('vincular atualiza a issue e o PR; um vínculo do texto do PR não pode ser removido aqui', async () => {
  seed({ issues: [issue()], pulls: [pull()] })
  mocked.linkPull.mockResolvedValue(issue())
  await store.linkPull('I_1', 'PR_1')
  expect(shown()!.pulls).toHaveLength(1); expect(workspace.get().data.pulls.PR_1!.issues).toHaveLength(1)
  mocked.unlinkPull.mockResolvedValue({ issue: issue({ pulls: [pull()] }), fromText: true })
  mocked.fetchItems.mockResolvedValue({ issues: [issue({ pulls: [pull()] })], pulls: [pull({ issues: [issue()] })] })
  expect(await store.unlinkPull('I_1', 'PR_1')).toBe(false)
  expect(shown()!.pulls).toHaveLength(1)
})
it('a issue nova aparece como rascunho e é trocada pela real', async () => {
  seed({})
  const answer = deferred<Issue>(); mocked.createIssue.mockReturnValue(answer.promise)
  const done = store.createIssue(repo(), 'Nova', '')
  expect(Object.values(workspace.get().data.issues)).toMatchObject([{ title: 'Nova', draft: true }])
  answer.resolve(issue({ title: 'Nova' })); await done
  expect(Object.keys(workspace.get().data.issues)).toEqual(['I_1'])
})
it('a sincronização completa tira o que não está mais aberto ou acessível no GitHub', async () => {
  seed({ issues: [issue(), issue({ id: 'I_gone', number: 9 }), issue({ id: 'I_other', repo: 'someone/else' })] })
  mocked.searchIssues.mockImplementation(text => Promise.resolve(page(text.startsWith('is:open') ? [issue()] : [])))
  await store.sync('full')
  expect(Object.keys(workspace.get().data.issues)).toEqual(['I_1'])
})
it('a sincronização completa tira issues fechadas que foram apagadas', async () => {
  const closed = (id: string, updatedAt: string) => issue({ id, state: 'CLOSED', updatedAt })
  seed({ issues: [closed('I_1', '2026-03-01T00:00:00Z'), closed('I_gone', '2026-02-20T00:00:00Z')] })
  mocked.searchIssues.mockImplementation(text => Promise.resolve(page(text.startsWith('is:closed') ? [closed('I_1', '2026-03-01T00:00:00Z')] : [])))
  await store.sync('full'); expect(Object.keys(workspace.get().data.issues)).toEqual(['I_1'])
})
it('a sincronização completa mantém as páginas antigas já carregadas e confere o que foi apagado nelas', async () => {
  const closed = (id: string, updatedAt: string) => issue({ id, state: 'CLOSED', updatedAt })
  const recent = closed('I_1', '2026-03-01T00:00:00Z'), old = closed('I_old', '2026-01-02T00:00:00Z'), gone = closed('I_gone', '2026-01-01T00:00:00Z')
  mocked.searchIssues.mockImplementation((text, after) => Promise.resolve(!text.startsWith('is:closed') ? page([]) : after ? page([old, gone]) : { ...page([recent]), cursor: 'next', total: 3 }))
  await store.sync('full'); await store.loadMoreClosed(); expect(workspace.get().closedCursors).toEqual({})
  mocked.fetchItems.mockResolvedValue({ issues: [old], pulls: [] }); await store.sync('full')
  expect(Object.keys(workspace.get().data.issues).sort()).toEqual(['I_1', 'I_old']); expect(workspace.get().closedCursors).toEqual({})
})
it('Sincronizar durante a busca de mudanças ainda faz a carga completa', async () => {
  await store.sync('full')
  const answer = deferred<ReturnType<typeof page<Issue>>>(); mocked.searchIssues.mockReturnValueOnce(answer.promise)
  void store.sync('delta'); const full = store.sync('full'); mocked.fetchRepos.mockClear()
  answer.resolve(page([])); await full; expect(mocked.fetchRepos).toHaveBeenCalledTimes(1)
})
it('uma busca menor que termina antes não marca as listas como carregadas', async () => {
  const closed = deferred<ReturnType<typeof page<Issue>>>()
  mocked.fetchRepos.mockResolvedValue([repo(), repo({ id: 'R_2', name: 'ana/x' })])
  mocked.searchIssues.mockImplementation(text => text === 'is:closed user:me' ? closed.promise : Promise.resolve(page([])))
  const syncing = store.sync('full')
  await vi.waitFor(() => expect(mocked.searchIssues).toHaveBeenCalledWith('is:closed repo:ana/x')); await new Promise(resolve => setTimeout(resolve, 5))
  expect(workspace.get().ready).toEqual({ repos: true, issues: true, pulls: true, closed: false })
  closed.resolve(page([])); await syncing; expect(workspace.get().ready.closed).toBe(true)
})
it('depois da primeira carga, busca só o que mudou', async () => {
  await store.sync('full'); mocked.searchIssues.mockClear()
  await store.sync('delta')
  expect(mocked.searchIssues).toHaveBeenCalledTimes(1)
  expect(mocked.searchIssues.mock.calls[0]![0]).toMatch(/^updated:>=\d{4}-.*Z user:me$/)
})
it('um token recusado encerra a sessão', async () => {
  mocked.searchIssues.mockRejectedValue(new GitHubError(401, 'Token inválido ou expirado.'))
  await store.sync('full')
  expect(session.get()).toMatchObject({ account: null, message: 'Token inválido ou expirado.' })
  expect(workspace.get().data).toEqual(emptyData)
})
it('ignora respostas de uma sessão já encerrada', async () => {
  const answer = deferred<ReturnType<typeof page<Issue>>>(); mocked.searchIssues.mockReturnValue(answer.promise)
  const syncing = store.sync('full'); store.resetWorkspace()
  answer.resolve(page([issue()])); await syncing
  expect(workspace.get().data.issues).toEqual({})
})
it('abre com a cópia local antes de o GitHub responder, só quando a sessão é lembrada', async () => {
  localStorage.setItem('github-kanban:v1:token', 'github_pat_test'); await writeSnapshot(1, upsert(emptyData, { issues: [issue()] }))
  mocked.searchIssues.mockReturnValue(new Promise(() => {}))
  let stop = store.startWorkspace(1)
  await new Promise(resolve => setTimeout(resolve, 30)); expect(workspace.get().data.issues).toEqual({}); stop()
  session.set({ remembered: true }); stop = store.startWorkspace(1)
  await vi.waitFor(() => expect(shown()).toBeDefined()); expect(workspace.get().syncing).toBe('full'); stop()
  expect((await readSnapshot(1))?.data.issues.I_1).toBeDefined()
})
it('agrupa repositórios de outros donos na busca', () => {
  expect(store.qualifiers('me', [{ name: 'me/app' }, { name: 'ana/x' }])).toEqual(['user:me', 'repo:ana/x'])
  expect(store.qualifiers('me', Array.from({ length: 11 }, (_, index) => ({ name: `org/r${index}` })))).toEqual(['user:me', 'user:org'])
})
it('ligar um repositório de outra pessoa busca só ele', async () => {
  mocked.fetchRepos.mockResolvedValue([repo(), repo({ id: 'R_2', name: 'ana/x' })])
  preferences.set({ board: { base: 'none', except: [] }, issues: { base: 'none', except: [] }, pulls: null })
  const stop = store.startWorkspace(1); await vi.waitFor(() => expect(workspace.get().syncedAt).not.toBeNull())
  mocked.searchIssues.mockClear()
  preferences.set({ board: { base: 'none', except: ['me/app'] } }); expect(mocked.searchIssues).not.toHaveBeenCalled()
  preferences.set({ board: { base: 'none', except: ['ana/x'] } })
  await vi.waitFor(() => expect(mocked.searchIssues).toHaveBeenCalledTimes(2))
  expect(mocked.searchIssues.mock.calls.every(([text]) => text.endsWith('repo:ana/x'))).toBe(true)
  stop()
})
