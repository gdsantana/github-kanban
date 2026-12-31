import { Theme } from '@radix-ui/themes'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { agentLink } from '../agents/links'
import { sign } from '../agents/sign'
import type { BridgeState, Machine, Run } from '../agents/protocol'
import { agents, connectBridge, forgetBridge, startAgents } from '../store/agents'
import { emptyData, upsert } from '../store/data'
import { loadPreferences, parsePreferences, preferences } from '../store/preferences'
import { connect, disconnect, session } from '../store/session'
import { toasts } from '../store/toasts'
import * as store from '../store/workspace'
import { issue, pull, repo } from '../test/fixtures'
import { AgentsPage } from './AgentsPage'
import { BoardPage } from './BoardPage'
import { Dialogs } from './Dialogs'
import { PullsPage } from './ListPages'
import { closeDialog } from './state'

vi.mock('../store/workspace', async importOriginal => ({ ...await importOriginal<typeof store>(), moveIssue: vi.fn(), reviewPull: vi.fn(async () => true) }))
const machine = (change: Partial<Machine> = {}): Machine => ({ id: 'local', name: 'mac', online: true, problem: null, agents: ['claude', 'codex'], repos: ['me/app'], scanning: false, ...change })
const run = (change: Partial<Run> = {}): Run => ({ id: 't1', kind: 'develop', repo: 'me/app', number: 2, agent: 'claude', machine: 'local', state: 'working', message: 'Lendo a issue', folder: '/x', commit: null, startedAt: 1, endedAt: null, ...change })

let bridge: BridgeState, shown: string, impostor: boolean, tooLarge: boolean, sent: { path: string; method: string; body: unknown }[]
beforeEach(() => {
  closeDialog(); forgetBridge(); sent = []; shown = 'tela'; impostor = false; tooLarge = false; bridge = { machines: [machine(), machine({ id: 'desktop', name: 'desktop', online: false, problem: 'Sem rota', agents: [], repos: [] })], runs: [] }
  vi.mocked(store.moveIssue).mockClear(); vi.mocked(store.reviewPull).mockClear()
  session.set({ account: { id: 1, login: 'me', avatarUrl: '' }, remembered: true }); loadPreferences(1)
  const data = { ...upsert(emptyData, { issues: [issue({ id: 'I_2', number: 2, title: 'Sem PR' })], pulls: [pull()] }), repos: [repo()], details: { 'me/app': { methods: [], defaultMethod: 'SQUASH' as const, labels: { ready: 'L_r', 'in-progress': 'L_p' } } } }
  store.workspace.set({ base: data, data, ready: { repos: true, issues: true, pulls: true, closed: true }, checks: {} })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const { pathname, search } = new URL(url), content = (init.body ?? '') as string, method = init.method!, header = (init.headers as Record<string, string>).Authorization!
    const [, time = '', nonce = '', signature] = /^Bridge (\d+)\.([\w-]+)\.(\w+)$/.exec(header)!
    sent.push({ path: pathname, method, body: content ? JSON.parse(content) : undefined })
    expect(`${header}${url}${content}`).not.toContain('certo')
    if (signature !== await sign('certo', 'request', time, nonce, method, pathname + search, content)) return Response.json({ error: 'Código de conexão inválido.' }, { status: 401 })
    const answer = async (body: unknown, status = 200) => { const text = JSON.stringify(body); return new Response(text, { status, headers: { 'X-Bridge-Proof': await sign(impostor ? 'outro' : 'certo', 'answer', nonce, String(status), text) } }) }
    if (pathname === '/runs') { bridge = { ...bridge, runs: [run({ number: (sent.at(-1)!.body as Run).number, kind: (sent.at(-1)!.body as Run).kind })] }; return answer(bridge.runs[0]) }
    if (pathname.endsWith('/review')) return tooLarge ? answer({ error: 'A revisão é grande demais.' }, 413) : answer({ text: 'Falta um teste' })
    if (pathname.endsWith('/keys')) return (sent.at(-1)!.body as { screen: string }).screen === shown ? answer({ text: 'próxima', screen: shown = 'depois' }) : answer({ error: 'A tela do agente mudou.' }, 409)
    return answer(pathname.endsWith('/output') ? { text: 'saída do agente', screen: shown } : bridge)
  }))
})
afterEach(() => { forgetBridge(); vi.unstubAllGlobals() })
const findRole = (role: string, name: string | RegExp) => screen.findByRole(role, { name })
const show = (page: React.ReactNode) => { render(<Theme>{page}<Dialogs /></Theme>); return userEvent.setup({ pointerEventsCheck: 0 }) }
async function choose(user: ReturnType<typeof userEvent.setup>, menu: string, item: string) { await user.click(screen.getByRole('button', { name: menu })); await user.click(await screen.findByRole('menuitem', { name: item })) }

it('conecta com o código, guarda-o e mostra os computadores', async () => {
  const user = show(<AgentsPage />)
  await user.type(screen.getByLabelText('Código de conexão'), 'errado'); await user.click(screen.getByRole('button', { name: 'Conectar' }))
  expect((await screen.findByRole('alert')).textContent).toContain('não foi aceito'); expect(localStorage.getItem('github-kanban:v2:bridge-token')).toBeNull()
  await user.clear(screen.getByLabelText('Código de conexão')); await user.type(screen.getByLabelText('Código de conexão'), 'certo'); await user.click(screen.getByRole('button', { name: 'Conectar' }))
  expect(await screen.findByText('mac')).toBeTruthy(); expect(screen.getByText('Sem rota')).toBeTruthy(); expect(localStorage.getItem('github-kanban:v2:bridge-token')).toBe('1:certo')
})
it('não guarda o código em uma sessão que não é lembrada', async () => {
  session.set({ remembered: false }); await connectBridge('certo')
  expect(agents.get().status).toBe('online'); expect(localStorage.getItem('github-kanban:v2:bridge-token')).toBeNull()
})
it('inicia o desenvolvimento, abre o terminal e move a issue para In Progress', async () => {
  await connectBridge('certo'); const user = show(<BoardPage />)
  await choose(user, 'Ações da issue #2', 'Desenvolver com agente…')
  await user.type(await screen.findByLabelText('Orientação (opcional)'), 'com testes'); await user.click(screen.getByRole('switch', { name: /abrir um PR em rascunho/ })); expect(screen.getByText(/Este repositório é público/)).toBeTruthy(); await user.click(screen.getByRole('button', { name: 'Iniciar agente' }))
  expect(await screen.findByText('saída do agente')).toBeTruthy()
  expect(sent.find(({ path }) => path === '/runs')).toMatchObject({ method: 'POST', body: { kind: 'develop', repo: 'me/app', number: 2, machine: 'local', agent: 'claude', approval: 'ask', publish: true, note: 'com testes' } })
  expect(store.moveIssue).toHaveBeenCalledWith(expect.objectContaining({ id: 'I_2' }), 'in-progress')
})
it('por padrão não publica, e mover a issue é uma escolha', async () => {
  await connectBridge('certo'); const user = show(<BoardPage />)
  await choose(user, 'Ações da issue #2', 'Desenvolver com agente…'); await user.click(await screen.findByRole('switch', { name: /Mover a issue/ })); await user.click(screen.getByRole('button', { name: 'Iniciar agente' }))
  expect(await screen.findByText('saída do agente')).toBeTruthy(); expect(sent.find(({ path }) => path === '/runs')!.body).toMatchObject({ publish: false }); expect(store.moveIssue).not.toHaveBeenCalled()
})
it('só em um repositório privado começa no automático', async () => {
  store.workspace.set(({ data }) => ({ data: { ...data, repos: [repo({ isPrivate: true })] } }))
  await connectBridge('certo'); const user = show(<BoardPage />)
  await choose(user, 'Ações da issue #2', 'Desenvolver com agente…'); await user.click(await findRole('button', 'Iniciar agente')); expect(await screen.findByText('saída do agente')).toBeTruthy()
  expect(sent.find(({ path }) => path === '/runs')!.body).toMatchObject({ approval: 'auto' }); expect(screen.queryByText(/Este repositório é público/)).toBeNull()
})
it('não troca o computador que ofereceu, mesmo sem a pessoa escolher', async () => {
  bridge = { ...bridge, machines: [machine(), machine({ id: 'desktop', name: 'desktop' })] }; await connectBridge('certo'); const user = show(<BoardPage />)
  await choose(user, 'Ações da issue #2', 'Desenvolver com agente…'); await findRole('button', 'Iniciar agente')
  act(() => agents.set({ machines: [machine({ online: false }), machine({ id: 'desktop', name: 'desktop' })] }))
  expect(screen.getByRole('alert').textContent).toContain('mac: sem conexão'); expect((screen.getByRole('button', { name: 'Iniciar agente' }) as HTMLButtonElement).disabled).toBe(true)
})
it('entrar em outra sessão apaga o código da sessão lembrada', async () => {
  const key = 'github-kanban:v2:bridge-token', viewer = (databaseId: number) => vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: { viewer: { databaseId, login: 'x', avatarUrl: '' } } })))
  for (const [id, remember, kept] of [[1, true, true], [1, false, false], [2, true, false]] as const) {
    localStorage.setItem('github-kanban:v2:account', JSON.stringify({ id: 1, login: 'me', avatarUrl: '' })); localStorage.setItem(key, '1:certo'); viewer(id)
    await connect('github_pat_x', remember); expect(localStorage.getItem(key)).toBe(kept ? '1:certo' : null)
  }
})
it('não troca o computador escolhido se ele perder a conexão', async () => {
  bridge = { ...bridge, machines: [machine(), machine({ id: 'desktop', name: 'desktop' })] }; await connectBridge('certo'); const user = show(<BoardPage />)
  await choose(user, 'Ações da issue #2', 'Desenvolver com agente…'); await user.click((await screen.findAllByRole('combobox'))[0]!); await user.click(await screen.findByRole('option', { name: 'desktop' }))
  act(() => agents.set({ machines: [machine(), machine({ id: 'desktop', name: 'desktop', online: false, agents: [], repos: [] })] }))
  expect(screen.getByRole('alert').textContent).toContain('desktop: sem conexão'); expect((screen.getByRole('button', { name: 'Iniciar agente' }) as HTMLButtonElement).disabled).toBe(true)
})
it('o acesso ao bridge termina com a sessão, também nas outras abas', async () => {
  const stop = startAgents(); await connectBridge('certo'); expect(agents.get().status).toBe('online')
  localStorage.removeItem('github-kanban:v2:bridge-token'); window.dispatchEvent(new StorageEvent('storage', { key: 'github-kanban:v2:bridge-token', newValue: null })); expect(agents.get()).toMatchObject({ status: 'off', machines: [] })
  await connectBridge('certo'); disconnect('expirou'); expect(localStorage.getItem('github-kanban:v2:bridge-token')).toBeNull()
  stop(); expect(agents.get().status).toBe('off'); sent = []; startAgents()(); expect(sent).toEqual([])
})
it('não usa o código salvo por outra conta, nem o de outra aba', async () => {
  const key = 'github-kanban:v2:bridge-token'
  await connectBridge('certo'); expect(localStorage.getItem(key)).toBe('1:certo'); startAgents()(); sent = []
  for (const other of [{ remembered: false }, { account: { id: 2, login: 'outra', avatarUrl: '' }, remembered: true }]) {
    session.set(other); const stop = startAgents()
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: '1:certo' })); expect(agents.get().status).toBe('off'); stop()
  }
  expect(sent).toEqual([])
})
it('não aceita respostas de outro programa na porta do bridge', async () => {
  impostor = true; await connectBridge('certo'); expect(agents.get()).toMatchObject({ status: 'offline', machines: [], error: expect.stringContaining('não provou ser o bridge') }); expect(localStorage.getItem('github-kanban:v2:bridge-token')).toBeNull()
})
it('mostra a revisão para a pessoa ajustar e só publica quando ela pede', async () => {
  bridge = { ...bridge, runs: [run({ kind: 'review', number: 10, state: 'idle', commit: 'abcdef1234' })] }; await connectBridge('certo'); const user = show(<PullsPage />)
  await user.click(await findRole('button', /Agente em #10/)); const box = await screen.findByLabelText('Revisão, em Markdown') as HTMLTextAreaElement
  expect(box.value).toBe('Falta um teste'); expect(screen.getByText(/recebeu commits depois/)).toBeTruthy(); expect(store.reviewPull).not.toHaveBeenCalled()
  await user.type(box, '!'); await user.click(screen.getByRole('button', { name: 'Publicar como comentário no PR' }))
  expect(store.reviewPull).toHaveBeenCalledWith(expect.objectContaining({ number: 10 }), 'Falta um teste!', 'abcdef1234'); expect(await screen.findByRole('button', { name: 'Publicada' })).toBeTruthy()
})
it('o texto ajustado fica quando o agente trabalha de novo ou o diálogo fecha', async () => {
  const review = run({ kind: 'review', number: 10, state: 'idle', commit: 'abc' }); bridge = { ...bridge, runs: [review] }; await connectBridge('certo'); const user = show(<PullsPage />)
  await user.click(await findRole('button', /Agente em #10/)); await user.type(await screen.findByLabelText('Revisão, em Markdown'), '!')
  act(() => agents.set({ runs: [{ ...review, state: 'working' }] })); expect(screen.queryByLabelText('Revisão, em Markdown')).toBeNull(); act(() => agents.set({ runs: [review] }))
  expect((await screen.findByLabelText('Revisão, em Markdown') as HTMLTextAreaElement).value).toBe('Falta um teste!')
  // The next version cannot be read: the person must know that this one is older.
  tooLarge = true; act(() => agents.set({ runs: [{ ...review, state: 'working' }] })); act(() => agents.set({ runs: [review] }))
  expect((await findRole('alert', '')).textContent).toContain('grande demais'); expect(screen.queryByRole('button', { name: 'Publicar como comentário no PR' })).toBeNull(); expect(screen.getByRole('button', { name: 'Publicar a versão anterior' })).toBeTruthy(); tooLarge = false
  await user.keyboard('{Escape}'); await user.click(await findRole('button', /Agente em #10/)); expect((await screen.findByLabelText('Revisão, em Markdown') as HTMLTextAreaElement).value).toBe('Falta um teste!')
})
it('não aceita tecla para uma pergunta escondida atrás de um erro', async () => {
  bridge = { ...bridge, runs: [run({ state: 'blocked' })] }; await connectBridge('certo'); const user = show(<BoardPage />)
  await user.click(await findRole('button', /Agente em #2/)); const enter = await findRole('button', 'Enter') as HTMLButtonElement; await vi.waitFor(() => expect(enter.disabled).toBe(false), 2_000)
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('caiu') })); expect(await screen.findByText(/O bridge não respondeu/, {}, { timeout: 4_000 })).toBeTruthy(); expect(enter.disabled).toBe(true)
})
it('a tecla vale só para a tela que a pessoa viu', async () => {
  bridge = { ...bridge, runs: [run({ state: 'blocked' })] }; await connectBridge('certo'); const user = show(<BoardPage />)
  await user.click(await findRole('button', /Agente em #2/)); const enter = await findRole('button', 'Enter')
  await vi.waitFor(() => expect((enter as HTMLButtonElement).disabled).toBe(false), 2_000)
  shown = 'outra pergunta'; await user.click(enter); expect(sent.find(({ path }) => path.endsWith('/keys'))!.body).toEqual({ key: 'enter', screen: 'tela' }); await vi.waitFor(() => expect(toasts.get().items.at(-1)!.text).toContain('tela do agente mudou'))
})
it('o OpenCode sempre pergunta, e a revisão não pede permissões', async () => {
  bridge = { ...bridge, machines: [machine({ agents: ['opencode'] })] }; await connectBridge('certo'); const user = show(<BoardPage />)
  await choose(user, 'Ações da issue #2', 'Desenvolver com agente…'); await user.click(await findRole('button', 'Iniciar agente')); expect(await screen.findByText('saída do agente')).toBeTruthy()
  expect(sent.find(({ path }) => path === '/runs')!.body).toMatchObject({ agent: 'opencode', approval: 'ask' })
})
it('a revisão começa sem publicar no GitHub e não move nada', async () => {
  await connectBridge('certo'); const user = show(<PullsPage />)
  await choose(user, 'Ações do PR #10', 'Revisar com agente…'); await user.click(await screen.findByRole('button', { name: 'Iniciar agente' }))
  expect(await screen.findByText('saída do agente')).toBeTruthy()
  expect(sent.find(({ path }) => path === '/runs')!.body).toMatchObject({ kind: 'review', number: 10, publish: false }); expect(store.moveIssue).not.toHaveBeenCalled()
})
it('explica o que falta quando não há conexão ou clone', async () => {
  const user = show(<BoardPage />)
  await choose(user, 'Ações da issue #2', 'Desenvolver com agente…')
  expect(await screen.findByRole('link', { name: 'Abrir no Claude Code' })).toBeTruthy(); closeDialog()
  bridge = { ...bridge, machines: [machine({ repos: [] })] }; await connectBridge('certo')
  await choose(user, 'Ações da issue #2', 'Desenvolver com agente…')
  expect(await screen.findByText(/Nenhum computador conectado tem me\/app clonado/)).toBeTruthy(); expect((screen.getByRole('button', { name: 'Iniciar agente' }) as HTMLButtonElement).disabled).toBe(true)
})
it('o link abre o agente escolhido com a tarefa e as instruções da pessoa', async () => {
  const user = show(<><AgentsPage /><PullsPage /></>)
  await user.type(screen.getByLabelText('Instruções para revisar'), 'só & sério')
  const open = async () => { await user.click(screen.getByRole('button', { name: 'Ações do PR #10' })); const link = new URL((await screen.findByRole<HTMLAnchorElement>('menuitem', { name: /^Abrir no (Claude|Codex)/ })).href); await user.keyboard('{Escape}'); return link }
  const claude = await open()
  expect([claude.protocol, claude.searchParams.get('repo')]).toEqual(['claude-cli:', 'me/app']); expect(claude.searchParams.get('q')).toMatch(/^Revise o pull request #10 [^]*só & sério$/)
  act(() => preferences.set(({ links }) => ({ links: { ...links, agent: 'codex' } }))); const codex = await open()
  expect([codex.protocol, codex.searchParams.get('originUrl')]).toEqual(['codex:', 'https://github.com/me/app.git']); expect(codex.searchParams.get('prompt')).toContain('só & sério'); expect(sent).toEqual([])
})
it('o texto do link cabe no limite do Claude Code e preferências antigas continuam valendo', () => {
  const long = { agent: 'claude' as const, develop: 'x'.repeat(2000), review: 'x'.repeat(2000) }
  for (const kind of ['develop', 'review'] as const) expect(new URL(agentLink(long, kind, `${'o'.repeat(39)}/${'r'.repeat(100)}`, 99999)).searchParams.get('q')!.length).toBeLessThan(5000)
  expect(parsePreferences({ version: 2, boardRepo: 'me/app' }, null)).toMatchObject({ boardRepo: 'me/app', links: { agent: 'claude', develop: '', review: '' } }); expect(parsePreferences({ version: 2, links: { agent: 'toString', develop: 1 } }, null).links).toEqual({ agent: 'claude', develop: '', review: '' })
})
it('mostra no card que o agente precisa da pessoa', async () => {
  bridge = { ...bridge, runs: [run({ state: 'blocked' })] }; await connectBridge('certo'); const user = show(<BoardPage />)
  await user.click(screen.getByRole('button', { name: 'Agente em #2: Precisa de você' }))
  const dialog = await screen.findByRole('dialog'); expect(within(dialog).getByText('hc attach t1')).toBeTruthy(); expect(await within(dialog).findByText('saída do agente')).toBeTruthy()
})
