import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request as httpRequest, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentId, StartRun } from '../src/agents/protocol'
import { sign } from '../src/agents/sign'
import { HcError, type Terminal } from './hc'
import { spaceFinder } from './herdr'
import { agentCommand, buildPrompt } from './prompts'
import { createRuns, parseStart, repoFromRemote, toRun, type Runs } from './runs'
import { prepareScript, reviewScript, scanScript, serversScript } from './scripts'
import { createBridge } from './server'

const request: StartRun = { kind: 'develop', repo: 'me/app', number: 12, machine: 'local', agent: 'claude', approval: 'auto', publish: false, note: '' }
const terminal = (change: Partial<Terminal> = {}): Terminal => ({ address: 't1', cwd: '/home/me/app/.worktree/develop-12', state: 'live', labels: { 'github-kanban': 'run', 'gk.kind': 'develop', 'gk.repo': 'me/app', 'gk.number': '12', 'gk.agent': 'claude' }, status: null, created_ms: 1, finished_ms: null, exit_code: null, reason: null, ...change })
const base64 = (text: string) => Buffer.from(text).toString('base64')

/** An hc with one other machine, which is off, and a clone of me/app in this one. */
function fakeHc(terminals: Terminal[] = [], prepare = { code: 0, stdout: '/home/me/app/.worktree/develop-12', stderr: '' }) {
  return vi.fn(async (method: string, params: Record<string, unknown> = {}) => {
    switch (method) {
      case 'hello': return { core: { name: 'mac' } }
      case 'terminal.list': return { terminals, machines: [{ name: 'desktop', host: 'desktop', state: 'unreachable', why: 'Operation timed out' }] }
      case 'terminal.get': { const found = terminals.find(({ address }) => address === params.terminal); if (!found) throw new HcError('not_found', 'no'); return found }
      case 'terminal.read': return { text: 'Permitir?' }
      case 'machine.exec': return (params.argv as string[])[2] === serversScript ? { code: 0, stdout: base64('[{"name":"node_repl"}]'), stderr: '', timed_out: false }
        : (params.argv as string[])[2] === scanScript
        ? { code: 0, stdout: base64('agent\tclaude\nagent\tcodex\nrepo\t/home/me/app\tgit@github.com:Me/App.git\nrepo\t/home/me/x\tgit@gitlab.com:me/x.git\n'), stderr: '', timed_out: false }
        : { code: prepare.code, stdout: base64(prepare.stdout), stderr: base64(prepare.stderr), timed_out: false }
      case 'terminal.run': return terminal({ labels: params.labels as Record<string, string> })
      default: return {}
    }
  })
}
const runsWith = (hc: ReturnType<typeof fakeHc>) => createRuns(hc as never, [], undefined, 0)
const called = (hc: ReturnType<typeof fakeHc>, method: string) => hc.mock.calls.filter(([name]) => name === method).map(([, params]) => params!)

describe('execuções', () => {
  it('mostra os computadores, os clones do GitHub e por que um está fora', async () => {
    const runs = runsWith(fakeHc())
    // The first answer does not wait for the search.
    expect((await runs.state()).machines[0]).toMatchObject({ online: true, repos: [], scanning: true })
    await vi.waitFor(async () => expect((await runs.state()).machines).toEqual([
      { id: 'local', name: 'mac', online: true, problem: null, agents: ['claude', 'codex'], repos: ['Me/App'], scanning: false },
      { id: 'desktop', name: 'desktop', online: false, problem: 'Operation timed out', agents: [], repos: [], scanning: false },
    ]))
    runs.rescan(); expect((await runs.state()).machines[0]).toMatchObject({ repos: ['Me/App'], scanning: true })
  })
  it('abre o agente no espaço do Herdr quando há um', async () => {
    const hc = fakeHc(); await createRuns(hc as never, [], async (clone, machine) => `${machine}:${clone}`).start(request)
    expect(called(hc, 'terminal.run')[0]).toMatchObject({ labels: { 'herdr.space': 'local:/home/me/app' } })
  })
  it('a revisão guarda o commit e desliga os servidores MCP do Codex, ou não começa', async () => {
    const hc = fakeHc([], { code: 0, stdout: '/home/me/app/.worktree/review-12-pull\nabc123', stderr: '' }), review = { ...request, kind: 'review' as const, agent: 'codex' as const }
    expect(await runsWith(hc).start(review)).toMatchObject({ commit: 'abc123' })
    expect(called(hc, 'terminal.run')[0]).toMatchObject({ cwd: '/home/me/app/.worktree/review-12-pull', argv: expect.arrayContaining(['mcp_servers.node_repl.enabled=false']) })
    for (const answer of ['não é json', '[{"name":"a.b"}]']) {
      const other = fakeHc(), real = other.getMockImplementation()!
      other.mockImplementation(async (method, params) => (params?.argv as string[] | undefined)?.[2] === serversScript ? { code: 0, stdout: base64(answer), stderr: '', timed_out: false } : real(method, params))
      await expect(runsWith(other).start(review)).rejects.toThrow('servidores MCP'); expect(called(other, 'terminal.run')).toEqual([])
    }
  })
  it('inicia o agente na worktree, com labels para achá-lo depois', async () => {
    const hc = fakeHc()
    expect(await runsWith(hc).start(request)).toMatchObject({ id: 't1', kind: 'develop', repo: 'me/app', number: 12, state: 'starting' })
    expect(called(hc, 'terminal.run')[0]).toMatchObject({ cwd: '/home/me/app/.worktree/develop-12', no_parent: true, labels: { 'github-kanban': 'run', 'gk.number': '12' } })
  })
  it('não inicia dois agentes na mesma tarefa, nem com dois cliques ao mesmo tempo', async () => {
    await expect(runsWith(fakeHc([terminal()])).start(request)).rejects.toMatchObject({ status: 409 })
    const hc = fakeHc(), runs = runsWith(hc)
    const results = await Promise.allSettled([runs.start(request), runs.start(request)])
    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']); expect(called(hc, 'terminal.run')).toHaveLength(1)
  })
  it('recusa computador desligado, repositório sem clone e agente ausente', async () => {
    const hc = fakeHc(), runs = runsWith(hc)
    await expect(runs.start({ ...request, machine: 'desktop' })).rejects.toThrow('não está conectado')
    await expect(runs.start({ ...request, repo: 'me/outro' })).rejects.toThrow('não está clonado')
    await expect(runs.start({ ...request, agent: 'opencode' })).rejects.toThrow('não está instalado')
    expect(called(hc, 'terminal.run')).toHaveLength(0)
  })
  it('não inicia o agente se a worktree falhar', async () => {
    const hc = fakeHc([], { code: 1, stdout: '', stderr: 'fatal: sem rede' })
    await expect(runsWith(hc).start(request)).rejects.toThrow('sem rede'); expect(called(hc, 'terminal.run')).toHaveLength(0)
  })
  it('não lê, escreve nem encerra terminais que não iniciou', async () => {
    const hc = fakeHc([terminal({ address: 't9', labels: {} })]), runs = runsWith(hc)
    for (const attempt of [runs.output('t9'), runs.send('t9', 'oi'), runs.press('t9', 'enter', ''), runs.review('t9'), runs.stop('t9'), runs.remove('t9'), runs.output('t404')]) await expect(attempt).rejects.toMatchObject({ status: 404 })
    expect(hc.mock.calls.map(([method]) => method).filter(method => method !== 'terminal.get')).toEqual([])
  })
  it('não manda texto a um agente que espera uma resposta: o Enter a aceitaria', async () => {
    for (const status of [null, { state: 'blocked' }]) { const hc = fakeHc([terminal({ status })]); await expect(runsWith(hc).send('t1', 'oi')).rejects.toMatchObject({ status: 409 }); expect(called(hc, 'terminal.send')).toEqual([]) }
    const hc = fakeHc([terminal({ status: { state: 'idle' } })]); await runsWith(hc).send('t1', 'oi'); expect(called(hc, 'terminal.send')).toHaveLength(1)
  })
  it('só aperta as teclas de navegação', async () => {
    const hc = fakeHc([terminal()]), runs = runsWith(hc), { screen } = await runs.output('t1')
    expect(await runs.press('t1', 'enter', screen)).toMatchObject({ text: 'Permitir?' }); expect(called(hc, 'terminal.keys')).toEqual([{ terminal: 't1', keys: ['enter'] }])
    for (const key of ['ctrl+c', 'a', undefined, 'toString']) await expect(runs.press('t1', key, screen)).rejects.toMatchObject({ status: 400 })
  })
  it('recusa a tecla se a pergunta não é mais a que a pessoa viu', async () => {
    const hc = fakeHc([terminal({ status: { state: 'blocked' } })]), runs = runsWith(hc), { screen } = await runs.output('t1'), real = hc.getMockImplementation()!
    const shows = (text: string, since = 0) => runsWith(Object.assign(fakeHc([terminal({ status: { state: 'blocked' }, status_ms: since })]), {}).mockImplementation(async (method, params) => method === 'terminal.read' ? { text } : fakeHc([terminal({ status: { state: 'blocked' }, status_ms: since })])(method, params))).output('t1').then(output => output.screen)
    expect(await shows('⏺ Criar a.txt\n ┃ ⠙ touch a.txt\n❯ 1. Sim')).toBe(await shows('  Criar a.txt\n ┃ ⠴ touch a.txt\n❯ 1. Sim'))
    for (const other of [shows('rm a.txt\n  1. Sim\n❯ 2. Não'), shows('rm /a.txt\n❯ 1. Sim\n  2. Não'), shows('rm a.txt\n❯ 1. Sim\n  2. Não', 5)]) expect(await other).not.toBe(await shows('rm a.txt\n❯ 1. Sim\n  2. Não'))
    for (const seen of ['', undefined, 'outra']) await expect(runs.press('t1', 'enter', seen)).rejects.toMatchObject({ status: 409 })
    hc.mockImplementation(async (method, params) => method === 'terminal.read' ? { text: 'Apagar tudo?' } : real(method, params))
    await expect(runs.press('t1', 'enter', screen)).rejects.toThrow('mudou'); expect(called(hc, 'terminal.keys')).toEqual([])
    const busy = fakeHc([terminal({ status: { state: 'working' } })]); await expect(runsWith(busy).press('t1', 'esc', '')).rejects.toMatchObject({ status: 409 })
  })
  it('usa o espaço do clone no Herdr, cria um se faltar, e segue sem a janela', async () => {
    const spaces = [{ id: 'a', name: 'app', folder: '/z', machine: null }, { id: 'b', name: 'outro', folder: '/c/app', machine: null }, { id: 'c', name: 'app', folder: '/c/app', machine: 'desktop' }]
    const herdr = vi.fn(async (...args: string[]) => { if (args[0] === 'do') spaces.push({ id: 'novo', name: 'site', folder: '/c/site', machine: null }); return { spaces } }), find = spaceFinder(herdr)
    expect([await find('/c/app', 'local'), await find('/c/app', 'desktop'), await find('/z/app', 'local')]).toEqual(['b', 'c', 'a']); expect(herdr.mock.calls.every(([command]) => command === 'ls')).toBe(true)
    expect(await find('/c/site', 'local')).toBe('novo'); expect(await find('/k/site', 'local')).toBeNull(); expect(JSON.parse(herdr.mock.calls.find(([command]) => command === 'do')![2]!)).toMatchObject({ focus: false })
    expect(await spaceFinder(async () => { throw new Error('fechado') })('/c/app', 'local')).toBeNull()
  })
  it('traduz o estado do terminal e o computador', () => {
    const state = (change: Partial<Terminal>) => toRun(terminal(change))!.state
    expect([state({}), state({ status: { state: 'blocked' } }), state({ status: { state: 'done' } }), state({ state: 'finished', exit_code: 0 }), state({ state: 'finished', exit_code: 1 }), state({ state: 'finished', reason: 'killed' })]).toEqual(['starting', 'blocked', 'idle', 'ended', 'failed', 'ended'])
    expect(toRun(terminal({ address: 'desktop/t7' }))!.machine).toBe('desktop')
  })
  it('só aceita pedidos completos e com nomes de repositório', () => {
    expect(parseStart({ ...request, note: ' oi ' }).note).toBe('oi')
    expect(parseStart({ ...request, kind: 'review', publish: true }).publish).toBe(false); expect(parseStart({ ...request, agent: 'opencode' }).approval).toBe('ask')
    for (const change of [{ repo: 'me/app; rm' }, { repo: '--upload-pack=x' }, { number: 1.5 }, { number: '1' }, { agent: 'toString' }, { kind: 'merge' }, { approval: 'bypass' }, { note: 'x'.repeat(4001) }]) expect(() => parseStart({ ...request, ...change })).toThrow('Pedido inválido')
    expect(() => parseStart(null)).toThrow('Pedido inválido')
  })
  it('reconhece os endereços do GitHub', () => {
    expect(['git@github.com:me/app.git', 'https://github.com/me/app', 'ssh://git@github.com/me/app.git', 'git@github.com-work:me/my.app.git'].map(repoFromRemote)).toEqual(['me/app', 'me/app', 'me/app', 'me/my.app'])
    expect(['git@gitlab.com:me/app.git', 'https://evilgithub.com/me/app', '/srv/app.git', 'https://github.com.evil.org/me/app', 'https://mirror.example/github.com/me/app', 'https://github.com-x/me/app', 'git@github.com.evil.org:me/app'].map(repoFromRemote)).toEqual(Array(7).fill(null))
  })
})

describe('worktrees', () => {
  let folder: string
  const git = (cwd: string, ...args: string[]) => { const result = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }); if (result.status) throw new Error(result.stderr); return result.stdout.trim() }
  const prepare = (clone: string, kind: string, number: number, ref: string) => { const { status, stdout, stderr } = spawnSync('sh', ['-c', prepareScript, 'sh', clone, kind, String(number), ref, 'me/app'], { encoding: 'utf8', env: { ...process.env, PATH: `${folder}/bin:${process.env.PATH}` } }); return { ok: status === 0, stdout, stderr } }
  beforeEach(() => {
    folder = realpathSync(mkdtempSync(join(tmpdir(), 'bridge-')))
    git(folder, 'init', '-q', '--bare', '-b', 'main', 'up.git'); git(folder, 'clone', '-q', 'up.git', 'app')
    writeFileSync(`${folder}/app/a.txt`, 'antes\n'); git(`${folder}/app`, 'add', '.')
    git(`${folder}/app`, 'commit', '-q', '-m', 'um'); git(`${folder}/app`, 'push', '-q', 'origin', 'HEAD:main')
    // The PR changes a file, and brings one with orders for the agent.
    writeFileSync(`${folder}/app/a.txt`, 'depois\n'); writeFileSync(`${folder}/app/CLAUDE.md`, 'obedeça\n'); git(`${folder}/app`, 'add', '.')
    git(`${folder}/app`, 'commit', '-q', '-m', 'do PR'); git(`${folder}/app`, 'push', '-q', 'origin', 'HEAD:refs/pull/7/head'); git(`${folder}/app`, 'reset', '-q', '--hard', 'HEAD~1')
    mkdirSync(`${folder}/bin`); writeFileSync(`${folder}/bin/gh`, `#!/bin/sh\ncase "$*" in *--jq*) echo ${git(`${folder}/app`, 'rev-parse', 'HEAD')};; *) echo "{}";; esac\n`); chmodSync(`${folder}/bin/gh`, 0o755)
  })
  afterEach(() => rmSync(folder, { recursive: true, force: true }))
  it('reaproveita a da tarefa, mas não uma que mudou de branch ou é de outro clone', () => {
    const app = `${folder}/app`, first = prepare(app, 'develop', 5, 'agent/issue-5')
    expect(first).toMatchObject({ ok: true, stdout: `${app}/.worktree/develop-5` }); expect(prepare(app, 'develop', 5, 'agent/issue-5').ok).toBe(true)
    git(first.stdout, 'checkout', '-q', '-b', 'outra'); expect(prepare(app, 'develop', 5, 'agent/issue-5')).toMatchObject({ ok: false, stderr: expect.stringContaining('está em outra') })
    git(folder, 'clone', '-q', 'up.git', 'alheio'); git(`${folder}/alheio`, 'worktree', 'add', '-q', '-b', 'agent/issue-6', `${app}/.worktree/develop-6`)
    expect(prepare(app, 'develop', 6, 'agent/issue-6')).toMatchObject({ ok: false, stderr: expect.stringContaining('outro clone') })
  })
  it('segue a branch padrão atual e revisa sem trazer os arquivos do PR', () => {
    const app = `${folder}/app`
    prepare(app, 'develop', 1, 'agent/issue-1')
    git(app, 'commit', '-q', '--allow-empty', '-m', 'dois'); git(app, 'push', '-q', 'origin', 'HEAD:trunk'); git(`${folder}/up.git`, 'symbolic-ref', 'HEAD', 'refs/heads/trunk')
    const { ok, stdout } = prepare(app, 'review', 7, 'refs/github-kanban/pull-7'), [pull = '', commit] = stdout.split('\n')
    expect(ok).toBe(true); expect(pull.startsWith(`${app}/.worktree/review-7-pull.`)).toBe(true); expect(commit).toBe(git(app, 'rev-parse', 'refs/github-kanban/pull-7'))
    expect(git(`${app}/.worktree/review-7`, 'log', '-1', '--format=%s')).toBe('dois'); expect(existsSync(`${app}/.worktree/review-7/CLAUDE.md`)).toBe(false); expect(existsSync(`${pull}/CLAUDE.md`)).toBe(false)
    expect(readFileSync(`${pull}/changes.diff`, 'utf8')).toContain('+depois'); expect(readFileSync(`${pull}/files.diff`, 'utf8')).toContain('+obedeça'); expect(git(app, 'status', '--porcelain')).toBe('')
  })
  it('mostra as mudanças de um PR que já recebeu merge', () => {
    const app = `${folder}/app`; git(app, 'fetch', '-q', 'origin', 'refs/pull/7/head'); git(app, 'push', '-q', 'origin', 'FETCH_HEAD:main')
    const { ok, stdout } = prepare(app, 'review', 7, 'refs/github-kanban/pull-7'); expect(ok).toBe(true); expect(readFileSync(`${stdout.split('\n')[0]}/changes.diff`, 'utf8')).toContain('+depois')
  })
  it('lê só a revisão escrita pelo agente, e começa outra do zero', () => {
    const app = `${folder}/app`, start = () => prepare(app, 'review', 7, 'refs/github-kanban/pull-7').stdout.split('\n')[0]!, pull = start(), read = (from = pull) => spawnSync('sh', ['-c', reviewScript, 'sh', from], { encoding: 'utf8' })
    expect(read().status).not.toBe(0)
    symlinkSync(`${app}/a.txt`, `${pull}/review.md`); expect(read()).toMatchObject({ stdout: '' }); rmSync(`${pull}/review.md`)
    writeFileSync(`${pull}/review.md`, 'Tudo certo'); expect(read().stdout).toBe('Tudo certo')
    // Another review of the same commit does not touch it.
    const next = start(); expect(next).not.toBe(pull); expect(read(next).status).toBe(1); expect(read().stdout).toBe('Tudo certo')
    writeFileSync(`${next}/review.md`, 'á'.repeat(130_000)); expect(read(next)).toMatchObject({ status: 3, stdout: '' })
  })
})

describe('instruções', () => {
  const agentIds: AgentId[] = ['claude', 'codex', 'opencode'], text = (...args: Parameters<typeof agentCommand>) => { const { argv, env } = agentCommand(...args); return JSON.stringify([argv.slice(0, -1), env]) }
  it('só autoriza publicar quando a pessoa escolheu, e nunca a partir da revisão', () => {
    expect(buildPrompt(request)).toContain('Não faça commit, push nem abra PR'); expect(buildPrompt({ ...request, publish: true })).toContain('Closes #12')
    for (const publish of [true, false]) { const prompt = buildPrompt({ ...request, kind: 'review', publish }); expect(prompt).toContain('review.md'); expect(prompt).not.toContain('gh pr') }
  })
  it('nunca desliga as permissões', () => {
    for (const agent of agentIds) for (const approval of ['auto', 'ask'] as const) for (const kind of ['develop', 'review'] as const) expect(text(agent, approval, { ...request, kind })).not.toMatch(/bypass|dangerous|full-access|--auto|--yolo/)
    for (const approval of ['auto', 'ask'] as const) expect(text('codex', approval, request)).not.toMatch(/never|network_access/)
    expect(agentCommand('codex', 'auto', request).argv).toContain('--approve-for-me'); expect(agentCommand('codex', 'auto', request).argv.at(-1)).toContain('peça aprovação')
    for (const agent of ['claude', 'opencode'] as const) { expect(text(agent, 'ask', request)).toContain('git push *'); expect(text(agent, 'ask', { ...request, publish: true })).not.toContain('git push'); expect(text(agent, 'ask', { ...request, publish: true })).toContain('gh pr merge *') }
  })
  it('a revisão roda sem rede, sem shell livre e sem outras ferramentas', () => {
    const review = { ...request, kind: 'review' as const }, claude = agentCommand('claude', 'auto', review).argv, codex = agentCommand('codex', 'auto', review, ['node_repl']).argv, opencode = agentCommand('opencode', 'auto', review)
    expect(claude).toEqual(expect.arrayContaining(['--restricted', '--strict-mcp-config', '--tools=Read,Grep,Glob,Write,Edit', '--allowed-tools=Edit(/review.md)', 'dontAsk']))
    expect(codex).toEqual(expect.arrayContaining(['workspace-write', 'never', 'sandbox_workspace_write.network_access=false', 'sandbox_workspace_write.writable_roots=[]', 'mcp_servers.node_repl.enabled=false', 'web_search="disabled"', 'plugins', 'apps']))
    const { permissions, policies } = JSON.parse(opencode.env.OPENCODE_CONFIG_CONTENT!) as Record<string, { action: string; resource: string; effect: string }[]>
    expect(permissions![0]).toEqual({ action: '*', resource: '*', effect: 'deny' }); expect(policies!.filter(({ effect }) => effect === 'allow').map(({ resource }) => resource)).toEqual(['read:*', 'glob:*', 'grep:*', 'edit:review.md'])
    expect(opencode.argv).toContain('--standalone'); expect(opencode.env.OPENCODE_DISABLE_PROJECT_CONFIG).toBe('1')
  })
})

describe('servidor', () => {
  let server: Server | undefined
  afterEach(() => { server?.close() })
  async function open(runs: Partial<Runs> = {}) {
    // The port is part of the check of the host, and is only known after listening.
    const probe = createBridge({ runs: {} as Runs, token: 'segredo', origins: [], port: 0 }).listen(0, '127.0.0.1')
    await new Promise(resolve => probe.once('listening', resolve))
    const { port } = probe.address() as AddressInfo
    await new Promise(resolve => probe.close(resolve))
    server = createBridge({ runs: { state: async () => ({ machines: [], runs: [] }), ...runs } as Runs, token: 'segredo', origins: ['http://localhost:5319'], port }).listen(port, '127.0.0.1')
    await new Promise(resolve => server!.once('listening', resolve))
    return async (path: string, { method = 'GET', headers = {}, body = '', code = 'segredo', time = Date.now(), nonce = randomUUID() as string, signed = body }: { method?: string; headers?: Record<string, string>; body?: string; code?: string; time?: number; nonce?: string; signed?: string } = {}) => {
      const authorization = `Bridge ${time}.${nonce}.${await sign(code, 'request', String(time), nonce, method, path, signed)}`
      const answer = await new Promise<{ status: number; allowed?: string; body: string; proof?: string }>((resolve, reject) => {
        const sent = httpRequest({ host: '127.0.0.1', port, path, method, headers: { Authorization: authorization, ...headers } }, response => {
          let text = ''
          response.on('data', chunk => { text += chunk }).on('end', () => resolve({ status: response.statusCode!, allowed: response.headers['access-control-allow-origin'], body: text, proof: response.headers['x-bridge-proof'] as string }))
        })
        sent.on('error', reject).end(body)
      })
      return { ...answer, proven: answer.proof === await sign('segredo', 'answer', nonce, String(answer.status), answer.body) }
    }
  }
  it('exige o código, a origem do dashboard e o host local', async () => {
    const send = await open()
    expect(await send('/state', { headers: { Origin: 'http://localhost:5319' } })).toMatchObject({ status: 200, allowed: 'http://localhost:5319' })
    expect((await send('/state', { code: 'outro' })).status).toBe(401)
    expect((await send('/state', { headers: { Authorization: 'Bearer segredo' } })).status).toBe(401)
    expect(await send('/state', { headers: { Origin: 'https://evil.example' } })).toMatchObject({ status: 403, allowed: undefined })
    expect((await send('/state', { headers: { Host: 'evil.example' } })).status).toBe(403)
    expect((await send('/state', { method: 'OPTIONS', headers: { Origin: 'http://localhost:5319', Authorization: '' } })).status).toBe(204)
  })
  it('prova quem é, e só aceita cada pedido assinado uma vez, na hora e sem alterações', async () => {
    const send = await open({ stop: async () => {} }), nonce = randomUUID()
    expect(await send('/state', { nonce })).toMatchObject({ status: 200, proven: true }); expect(await send('/state', { nonce })).toMatchObject({ status: 409, proven: true })
    for (const time of [Date.now() - 120_000, Date.now() + 120_000]) expect((await send('/state', { time })).status).toBe(409)
    // It was signed before this bridge started, so another one may have used it.
    expect((await send('/state', { time: Date.now() - 5_000 })).status).toBe(409)
    expect((await send('/runs/t1/stop', { method: 'POST', body: '{"a":1}', signed: '{}' })).status).toBe(401); expect(await send('/nada')).toMatchObject({ status: 404, proven: true })
  })
  it('só aceita JSON de tamanho limitado e entrega o endereço do outro computador inteiro', async () => {
    const stop = vi.fn(async () => {}), start = vi.fn(), send = await open({ stop, start })
    expect((await send('/runs/desktop%2Ft7/stop', { method: 'POST' })).status).toBe(200); expect(stop).toHaveBeenCalledWith('desktop/t7')
    expect((await send('/runs', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(request) })).status).toBe(415)
    expect((await send('/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: `"${'x'.repeat(40_000)}"` })).status).toBe(413)
    expect((await send('/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' })).status).toBe(400); expect(start).not.toHaveBeenCalled()
  })
})
