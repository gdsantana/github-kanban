// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest'
import { account } from './session'
import { useBoard } from './board'
import { request, loadIssues, linkedPRs, paginate } from '../services/github'
import type { Issue } from '../domain/kanban'
vi.mock('../services/github', async importOriginal => ({ ...await importOriginal<object>(), request: vi.fn(), loadIssues: vi.fn(), linkedPRs: vi.fn(), paginate: vi.fn() }))
const issue: Issue = { id: 'a/b#1', repo: 'a/b', number: 1, title: 'Work', url: 'https://github.com/a/b/issues/1', state: 'OPEN', labels: ['bug', 'status:ready'], prs: [] }
beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); account.value = { id: 1, login: 'test' }; vi.mocked(loadIssues).mockResolvedValue([issue]); vi.mocked(linkedPRs).mockResolvedValue([]); vi.mocked(paginate).mockResolvedValue([]) })
it('muta com labels atuais e confirma no GitHub antes de mudar dados', async () => {
  const board = useBoard(); board.prefs.selected = ['a/b']; board.issues.value = [issue]
  vi.mocked(request).mockResolvedValueOnce({ state: 'open', labels: [{ name: 'bug' }, { name: 'priority:high' }, { name: 'status:ready' }] }).mockResolvedValueOnce({})
  await board.move(issue, 'in-progress')
  expect(JSON.parse(vi.mocked(request).mock.calls[1]![1]!.body as string)).toEqual({ state: 'open', labels: ['bug', 'priority:high', 'status:in-progress'] })
})
it('falha de mutação mantém o estado remoto e exibe erro', async () => {
  const board = useBoard(); board.prefs.selected = ['a/b']; board.issues.value = [issue]
  vi.mocked(request).mockResolvedValueOnce({ state: 'open', labels: [{ name: 'bug' }] }).mockRejectedValueOnce(new Error('Falha ao mover'))
  await board.move(issue, 'ready'); expect(board.issues.value[0]!.labels).toEqual(issue.labels); expect(board.message.value).toBe('Falha ao mover')
})
it('reabrir Done exige confirmação e nunca altera o PR histórico', async () => {
  const done: Issue = { ...issue, state: 'CLOSED', prs: [{ number: 2, url: 'https://github.com/a/b/pull/2', state: 'MERGED', mergedAt: '2026-01-01', isDraft: false }] }
  const board = useBoard(); expect(await board.move(done, 'ready')).toBe('confirm'); expect(request).not.toHaveBeenCalled()
  vi.mocked(request).mockResolvedValueOnce({ state: 'closed', labels: [{ name: 'bug' }] }).mockResolvedValueOnce({}); vi.mocked(linkedPRs).mockResolvedValue(done.prs)
  await board.move(done, 'ready', true); expect(vi.mocked(request).mock.calls[1]![0]).toBe('/repos/a/b/issues/1'); expect(JSON.parse(vi.mocked(request).mock.calls[1]![1]!.body as string).state).toBe('open'); expect(done.prs[0]!.mergedAt).toBe('2026-01-01')
})
