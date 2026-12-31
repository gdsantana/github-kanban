import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as api from './api'
import { rest, setToken } from './client'

const fetcher = vi.fn<typeof fetch>()
const reply = (body: unknown, init?: ResponseInit) => fetcher.mockResolvedValueOnce(new Response(JSON.stringify(body), init))
const sent = (index = 0) => JSON.parse(fetcher.mock.calls[index]![1]!.body as string) as { query: string; variables: Record<string, unknown> }
beforeEach(() => { fetcher.mockReset(); vi.stubGlobal('fetch', fetcher); setToken('test-credential') })
afterEach(() => vi.unstubAllGlobals())

const raw = { id: 'I_1', number: 1, title: 'Issue', url: 'u', state: 'OPEN', stateReason: null, createdAt: '', updatedAt: '', repository: { nameWithOwner: 'me/app' }, author: null, labels: { nodes: [{ id: 'L', name: 'bug', color: 'fff' }] }, comments: { totalCount: 2 }, closedByPullRequestsReferences: { nodes: [{ id: 'PR_1', number: 10, title: 'PR', url: 'u', state: 'OPEN', isDraft: false, mergedAt: null, repository: { nameWithOwner: 'me/app' } }] } }

it('envia o token só no header e só para a API oficial', async () => {
  reply({})
  await rest('/user')
  expect(fetcher.mock.calls[0]![0]).toBe('https://api.github.com/user')
  expect((fetcher.mock.calls[0]![1]!.headers as Record<string, string>).Authorization).toBe('Bearer test-credential')
})
it('não repete o erro original de rede, que pode ter dados sensíveis', async () => {
  fetcher.mockRejectedValueOnce(new Error('sensitive'))
  await expect(rest('/user')).rejects.toThrow('Sem resposta do GitHub')
})
it('traz as issues com os PRs vinculados em uma única consulta', async () => {
  reply({ data: { search: { issueCount: 1, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [raw] } } })
  const page = await api.searchIssues('is:open user:me')
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(sent().query).toContain('closedByPullRequestsReferences(first:100,includeClosedPrs:true)')
  expect(page.items[0]).toMatchObject({ repo: 'me/app', comments: 2, labels: [{ name: 'bug' }], pulls: [{ id: 'PR_1', repo: 'me/app' }] })
})
it('percorre as páginas e informa quando a busca do GitHub corta o resultado', async () => {
  const page = (id: string, cursor: string | null) => ({ data: { search: { issueCount: 3, pageInfo: { hasNextPage: cursor !== null, endCursor: cursor }, nodes: [{ ...raw, id }] } } })
  reply(page('a', 'next')); reply(page('b', null))
  const seen: string[] = []
  expect((await api.searchAll(api.searchIssues, 'user:me', items => seen.push(...items.map(item => item.id)))).complete).toBe(false)
  expect(seen).toEqual(['a', 'b'])
  expect(sent(1).variables.after).toBe('next')
})
it('aceita dados parciais e avisa que faltou permissão', async () => {
  reply({ data: { search: { issueCount: 1, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [{ ...raw, closedByPullRequestsReferences: null }] } }, errors: [{ type: 'FORBIDDEN', message: 'no' }] })
  const page = await api.searchIssues('user:me')
  expect(page.denied).toBe(true); expect(page.items[0]!.pulls).toEqual([])
})
it('trata qualquer erro em uma mutação como falha', async () => {
  reply({ data: { closeIssue: null }, errors: [{ message: 'Resource not accessible by personal access token' }] })
  await expect(api.closeIssue('I_1', 'COMPLETED')).rejects.toThrow('permissão')
})
it('altera só as labels pedidas e devolve a issue atualizada', async () => {
  reply({ data: { result: { issue: raw } } })
  expect((await api.addLabels('I_1', ['L_ready'])).repo).toBe('me/app')
  expect(sent().query).toContain('result:addLabelsToLabelable'); expect(sent().variables).toEqual({ id: 'I_1', labelIds: ['L_ready'] })
})
it('valida um token novo sem trocar o da sessão atual', async () => {
  reply({ data: { viewer: { databaseId: 2, login: 'b', avatarUrl: '' } } }); reply({})
  await api.fetchViewer('other'); await rest('/user')
  expect(fetcher.mock.calls.map(([, init]) => (init!.headers as Record<string, string>).Authorization)).toEqual(['Bearer other', 'Bearer test-credential'])
})
it('ignora repositórios arquivados', async () => {
  const row = { node_id: 'R', full_name: 'me/a', html_url: 'u', private: false, archived: false, default_branch: 'main', has_issues: true }
  reply([row, { ...row, full_name: 'me/old', archived: true }])
  expect((await api.fetchRepos()).map(repo => repo.name)).toEqual(['me/a'])
})
