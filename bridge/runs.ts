import { createHash } from 'node:crypto'
import { agentKeys, agentNames, canApprove, isLive, type AgentId, type BridgeState, type Machine, type Output, type Run, type RunKind, type RunState, type StartRun } from '../src/agents/protocol.ts'
import { HcError, type Call, type ExecResult, type HcMachine, type Terminal } from './hc.ts'
import { agentCommand, issueBranch, pullRef } from './prompts.ts'
import type { FindSpace } from './herdr.ts'
import { prepareScript, reviewScript, scanScript, serversScript } from './scripts.ts'

export class BridgeError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

/** hc keeps the runs: these labels are all that the bridge needs to find them again after a restart. */
const mark = { 'github-kanban': 'run' }
const scanLife = 5 * 60_000, noteLimit = 4000

interface Scan { at: number; agents: AgentId[]; clones: Map<string, string>; problem: string | null }

/** Only the exact host counts. In the short SSH form, `github.com-name` is the usual alias for a second account. */
export function repoFromRemote(url: string) {
  return /^(?:(?:https|ssh):\/\/(?:[^@/]+@)?github\.com(?::\d+)?\/|(?:[^@/:]+@)?github\.com(?:-[\w-]+)?:)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url)?.[1] ?? null
}
function parseScan(text: string): Omit<Scan, 'at' | 'problem'> {
  const agents: AgentId[] = [], clones = new Map<string, string>()
  for (const line of text.split('\n')) {
    const [type, value = '', url = ''] = line.split('\t')
    if (type === 'agent' && Object.hasOwn(agentNames, value)) agents.push(value as AgentId)
    const repo = type === 'repo' && repoFromRemote(url)
    if (repo && !clones.has(repo)) clones.set(repo, value)
  }
  return { agents, clones }
}

function runState({ state, status, exit_code, reason }: Terminal): RunState {
  if (state === 'finished') return exit_code === 0 || reason === 'killed' ? 'ended' : 'failed'
  switch (status?.state) {
    case 'working': case 'blocked': case 'error': return status.state
    case 'idle': case 'done': return 'idle'
    default: return 'starting'
  }
}
export function toRun(terminal: Terminal): Run | null {
  const { 'github-kanban': marked, 'gk.kind': kind, 'gk.repo': repo, 'gk.number': number, 'gk.agent': agent, 'gk.commit': commit = null } = terminal.labels
  if (marked !== 'run' || !kind || !repo || !number || !agent) return null
  const slash = terminal.address.indexOf('/')
  return { id: terminal.address, kind: kind as RunKind, repo, number: Number(number), agent: agent as AgentId, machine: slash < 0 ? 'local' : terminal.address.slice(0, slash), state: runState(terminal), message: terminal.status?.msg ?? '', folder: terminal.cwd, commit, startedAt: terminal.created_ms, endedAt: terminal.finished_ms }
}

export function parseStart(body: unknown): StartRun {
  const { kind, repo, number, machine, agent, approval, publish, note } = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>
  const valid = (kind === 'develop' || kind === 'review')
    && typeof repo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(repo)
    && Number.isSafeInteger(number) && (number as number) > 0
    && typeof machine === 'string'
    && typeof agent === 'string' && Object.hasOwn(agentNames, agent)
    && (approval === 'auto' || approval === 'ask')
    && typeof publish === 'boolean'
    && typeof note === 'string' && note.length <= noteLimit
  if (!valid) throw new BridgeError(400, 'Pedido inválido.')
  return { kind, repo, number, machine, agent, approval: canApprove(agent as AgentId) ? approval : 'ask', publish: publish && kind === 'develop', note: note.trim() } as StartRun
}

/** An agent that shows a question. Its next key is the answer. */
const isWaiting = (state: RunState) => state === 'starting' || state === 'blocked'
/** Without the marks that agents animate while they wait: spinners anywhere, and the bullet that blinks before a line. */
const still = (text: string) => text.split('\n').map(line => line.replace(/[\u2800-\u28ff]/g, '').replace(/^[\s┃]*[·✢✳✶✻✽⏺●○◐◓◑◒*]?\s*/, '').trimEnd()).filter(Boolean).join('\n')
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** `roots` are the folders with the clones of this computer, instead of home. */
export function createRuns(call: Call, roots: string[] = [], findSpace: FindSpace = async () => null, redraw = 400) {
  const scans = new Map<string, Scan>(), scanning = new Map<string, Promise<Scan>>(), starting = new Set<string>()

  async function exec(machine: string, script: string, args: string[], seconds: number) {
    const result = await call<ExecResult>('machine.exec', { argv: ['sh', '-c', script, 'sh', ...args], timeout: seconds, ...(machine === 'local' ? {} : { on: machine }) }, (seconds + 10) * 1000)
    const text = (value: string) => Buffer.from(value, 'base64').toString('utf8')
    return { ok: result.code === 0, code: result.code, timedOut: result.timed_out, stdout: text(result.stdout), stderr: text(result.stderr).trim() }
  }

  async function scan(machine: string): Promise<Scan> {
    const saved = scans.get(machine)
    if (saved && Date.now() - saved.at < scanLife) return saved
    const running = scanning.get(machine)
    if (running) return running
    const current = (async () => {
      let result: Scan
      try {
        const { stdout, timedOut } = await exec(machine, scanScript, machine === 'local' ? roots : [], 20)
        result = { at: Date.now(), ...parseScan(stdout), problem: timedOut ? 'A busca por repositórios demorou demais.' : null }
      } catch (error) { result = { at: Date.now(), agents: [], clones: new Map(), problem: (error as Error).message } }
      scans.set(machine, result); scanning.delete(machine)
      return result
    })()
    scanning.set(machine, current)
    return current
  }

  const list = () => call<{ terminals: Terminal[]; machines: HcMachine[] }>('terminal.list', { all: true, labels: mark })
  const runsOf = (terminals: Terminal[]) => terminals.flatMap(terminal => toRun(terminal) ?? []).sort((a, b) => b.startedAt - a.startedAt)

  async function state(): Promise<BridgeState> {
    const [{ terminals, machines }, { core }] = await Promise.all([list(), call<{ core: { name: string } }>('hello')])
    const describe = (id: string, name: string, online: boolean, why: string | null): Machine => {
      if (!online) return { id, name, online, problem: why, agents: [], repos: [], scanning: false }
      // It goes on in the background: a slow computer must not hold the list of the others.
      void scan(id)
      const { agents = [], clones, problem = null } = scans.get(id) ?? {}
      return { id, name, online, problem, agents, repos: [...clones?.keys() ?? []].sort(), scanning: scanning.has(id) }
    }
    return {
      machines: [describe('local', core.name, true, null), ...machines.map(({ name, state, why }) => describe(name, name, state === 'connected', why ?? 'Sem conexão.'))],
      runs: runsOf(terminals),
    }
  }

  /** Without the full list, a server could act for an agent that must not reach anything. */
  async function codexServers(machine: string, folder: string) {
    const { ok, stdout } = await exec(machine, serversScript, [folder], 30)
    try {
      const names = (JSON.parse(ok ? stdout : '') as { name: string }[]).map(({ name }) => name)
      if (names.every(name => /^[\w-]+$/.test(name))) return names
    } catch { /* The same answer as for a name that cannot be turned off. */ }
    throw new BridgeError(502, 'Não foi possível desligar os servidores MCP do Codex para a revisão. Use outro agente.')
  }

  async function start(request: StartRun): Promise<Run> {
    const { kind, repo, number, machine, agent, approval } = request
    const key = `${kind} ${repo} ${number}`.toLowerCase()
    if (starting.has(key)) throw new BridgeError(409, 'Um agente já está começando esta tarefa.')
    starting.add(key)
    try {
      const { terminals, machines } = await list()
      if (machine !== 'local' && machines.find(({ name }) => name === machine)?.state !== 'connected') throw new BridgeError(409, 'Este computador não está conectado.')
      const same = runsOf(terminals).find(run => isLive(run.state) && `${run.kind} ${run.repo} ${run.number}`.toLowerCase() === key)
      if (same) throw new BridgeError(409, `Já existe um agente nesta tarefa (${same.id}). Encerre-o antes de iniciar outro.`)
      const { agents, clones } = await scan(machine)
      if (!agents.includes(agent)) throw new BridgeError(409, `${agentNames[agent]} não está instalado neste computador.`)
      const clone = [...clones].find(([name]) => name.toLowerCase() === repo.toLowerCase())?.[1]
      if (!clone) throw new BridgeError(409, `${repo} não está clonado neste computador.`)
      const prepared = await exec(machine, prepareScript, [clone, kind, String(number), kind === 'develop' ? issueBranch(number) : pullRef(number), repo], 120)
      if (!prepared.ok) throw new BridgeError(502, `Não foi possível preparar a worktree. ${prepared.timedOut ? 'O Git demorou demais.' : prepared.stderr.slice(-500)}`)
      const [folder = '', commit] = prepared.stdout.split('\n')
      const servers = kind === 'review' && agent === 'codex' ? await codexServers(machine, folder) : [], space = await findSpace(clone, machine)
      const terminal = await call<Terminal>('terminal.run', {
        ...agentCommand(agent, approval, request, servers),
        cwd: folder,
        no_parent: true,
        size: { cols: 110, rows: 48 },
        labels: { ...mark, 'gk.kind': kind, 'gk.repo': repo, 'gk.number': String(number), 'gk.agent': agent, ...(commit ? { 'gk.commit': commit } : {}), ...(space ? { 'herdr.space': space } : {}) },
        ...(machine === 'local' ? {} : { on: machine }),
      }, 60_000)
      return toRun(terminal)!
    } finally { starting.delete(key) }
  }

  /** Every other terminal of the person stays out of reach of the dashboard. */
  async function find(id: string) {
    const terminal = await call<Terminal>('terminal.get', { terminal: id }).catch(error => { if (error instanceof HcError && error.kind === 'not_found') return null; throw error })
    const run = terminal && toRun(terminal)
    if (!run || run.id !== id) throw new BridgeError(404, 'Execução não encontrada.')
    return { run, terminal }
  }
  const own = async (id: string) => (await find(id)).run

  /** While the agent waits, only the screen with the question, and the name that its answer must repeat. */
  async function view(id: string): Promise<Output> {
    const { run, terminal } = await find(id), waiting = isWaiting(run.state)
    const { text } = await call<{ text: string }>('terminal.read', { terminal: id, lines: waiting ? 0 : 400 })
    // The time tells two equal questions apart, when the first one was answered in the terminal.
    return { text, screen: waiting ? createHash('sha256').update(JSON.stringify([terminal.status_ms ?? 0, run.message, still(text)])).digest('hex') : '' }
  }

  return {
    state,
    start,
    /** The old lists stay until the new ones arrive. */
    rescan() { for (const saved of scans.values()) saved.at = 0 },
    output: view,
    /** What the agent of a review wrote, for the person to read and post. */
    async review(id: string) {
      const run = await own(id)
      if (run.kind !== 'review') throw new BridgeError(404, 'Esta execução não é uma revisão.')
      const { ok, code, stdout } = await exec(run.machine, reviewScript, [run.folder], 20)
      if (code === 3) throw new BridgeError(413, `A revisão é grande demais para o dashboard. Ela está em ${run.folder}/review.md.`)
      if (!ok || !stdout.trim()) throw new BridgeError(404, 'O agente ainda não escreveu a revisão.')
      return stdout
    },
    async send(id: string, text: unknown) {
      if (typeof text !== 'string' || !text.trim() || text.length > noteLimit) throw new BridgeError(400, 'Mensagem inválida.')
      const { state } = await own(id)
      if (!isLive(state)) throw new BridgeError(409, 'O agente já terminou.')
      // The Enter that sends the text would also accept a question of the start, such as trusting the folder.
      if (isWaiting(state)) throw new BridgeError(409, 'O agente espera uma resposta. Use as teclas.')
      await call('terminal.send', { terminal: id, text: text.trim() }, 90_000)
    },
    /** Answers a question that the agent shows as a menu, such as a permission. */
    async press(id: string, key: unknown, screen: unknown): Promise<Output> {
      if (!Object.hasOwn(agentKeys, String(key))) throw new BridgeError(400, 'Tecla inválida.')
      // The question may have changed, or been answered in the terminal, since the person read it.
      const now = await view(id)
      if (!now.screen || now.screen !== screen) throw new BridgeError(409, 'A tela do agente mudou. Confira a pergunta e responda de novo.')
      await call('terminal.keys', { terminal: id, keys: [key] })
      await pause(redraw)
      return view(id)
    },
    /** Ends the agent. The worktree and its changes stay. */
    async stop(id: string) {
      if (isLive((await own(id)).state)) await call('terminal.kill', { terminal: id })
    },
    async remove(id: string) {
      if (isLive((await own(id)).state)) throw new BridgeError(409, 'Encerre o agente antes de tirá-lo da lista.')
      await call('terminal.rm', { terminal: id })
    },
  }
}
export type Runs = ReturnType<typeof createRuns>
