import { agentNames, bridgePort, isLive, type AgentKey, type BridgeState, type Machine, type Output, type Run, type RunKind, type StartRun } from '../agents/protocol'
import { sign } from '../agents/sign'
import { createStore } from './createStore'
import { session } from './session'
import { bridgeTokenKey as tokenKey, readStorage, writeStorage } from './storage'
import { notify } from './toasts'

interface Agents {
  /** `off` has no connection code. `offline` has one, but the bridge does not answer. */
  status: 'off' | 'connecting' | 'online' | 'offline'
  error: string
  machines: Machine[]
  runs: Run[]
}
const initial: Agents = { status: 'off', error: '', machines: [], runs: [] }
export const agents = createStore<Agents>(initial)

const url = `http://127.0.0.1:${bridgePort}`
let token = ''

class BridgeError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

/** The GitHub token never goes to the bridge: the agents use the account of `gh` in their own computer. */
async function send<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const code = token, time = String(Date.now()), nonce = crypto.randomUUID(), content = body === undefined ? '' : JSON.stringify(body)
  let response: Response, text: string
  try {
    response = await fetch(`${url}${path}`, {
      method,
      // Starting an agent waits for the Git fetch in the other computer.
      signal: AbortSignal.timeout(180_000),
      // The code itself is never sent: any program could be listening on that port.
      headers: { Authorization: `Bridge ${time}.${nonce}.${await sign(code, 'request', time, nonce, method, path, content)}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: content }),
      // Chrome asks the person before an HTTPS site reaches this computer, and this makes the HTTP address acceptable.
      targetAddressSpace: 'loopback',
    } as RequestInit)
    text = await response.text()
  } catch { throw new BridgeError(0, 'O bridge não respondeu. Confira se ele está rodando neste computador e se o navegador permitiu o acesso.') }
  if (response.headers.get('X-Bridge-Proof') !== await sign(code, 'answer', nonce, String(response.status), text)) {
    // The bridge cannot sign for a code that it does not know.
    if (response.status === 401) throw new BridgeError(401, `O código de conexão não foi aceito. Se ele estiver certo, confira se outro programa está usando a porta ${bridgePort}.`)
    throw new BridgeError(0, `Quem respondeu na porta ${bridgePort} não provou ser o bridge. Confira se outro programa a está usando e se o bridge está atualizado.`)
  }
  const data = JSON.parse(text) as T & { error?: string }
  if (!response.ok) throw new BridgeError(response.status, data.error ?? 'O bridge respondeu com um erro.')
  return data
}

/** Reviews that the person is editing, by run. They outlive the dialog, and end with the connection. */
export const drafts = new Map<string, Draft>()
/** `read` is the text of the agent that `text` started from, and `sent` is what was posted. */
export interface Draft { read: string; text: string; sent: string }

let timer = 0, active = false, reading: Promise<void> | null = null
/** Whether the browser may tell the person about an agent while they look at something else. */
export const canAlert = () => typeof Notification !== 'undefined' && Notification.permission === 'granted'
function schedule() {
  clearTimeout(timer)
  const { runs, machines } = agents.get(), live = runs.some(run => isLive(run.state)), visible = document.visibilityState === 'visible'
  if (active && token && (visible || live && canAlert())) timer = window.setTimeout(() => void refresh(), visible && (live || machines.some(machine => machine.scanning)) ? 3_000 : 15_000)
}

/** Tells the person when an agent that was busy needs them, or stopped. */
function alertChanges(before: Run[], after: Run[]) {
  for (const run of after) {
    const old = before.find(({ id }) => id === run.id)?.state
    if ((old !== 'starting' && old !== 'working') || run.state === 'starting' || run.state === 'working') continue
    // Agents say that they are idle for a moment while they open.
    if (old === 'starting' && run.state === 'idle') continue
    const what = run.state === 'blocked' ? 'precisa de você' : run.state === 'idle' ? 'terminou o turno' : run.state === 'ended' ? 'encerrou' : 'parou com erro'
    const text = `${agentNames[run.agent]} ${what}: ${run.kind === 'develop' ? 'issue' : 'revisão do PR'} #${run.number} de ${run.repo}.`
    // Some browsers only allow it from a service worker.
    if (document.visibilityState !== 'visible' && canAlert()) try { new Notification(text, { tag: run.id }) } catch { /* The badge still shows it. */ }
    else if (run.state !== 'ended') notify(run.state === 'idle' ? 'success' : 'error', text)
  }
}

/** Keeps the same objects when nothing changed, so that the board does not render again on each reading. */
const keep = <T>(before: T, after: T) => JSON.stringify(before) === JSON.stringify(after) ? before : after

/** As with the GitHub token, the code is only saved in a browser that the person asked to be remembered. */
function remember() {
  const { account, remembered } = session.get()
  if (account && remembered) try { writeStorage(tokenKey, `${account.id}:${token}`) } catch (error) { notify('error', (error as Error).message) }
}
/** The code in `saved`, only for the remembered account that saved it: another tab may have a different one. */
function codeIn(saved: string | null) {
  const { account, remembered } = session.get(), owner = `${account?.id}:`
  return remembered && saved?.startsWith(owner) ? saved.slice(owner.length) : ''
}

/** `fresh` does not reuse a reading that began before the last action; `rescan` also looks for new clones and agents. */
export function refresh({ fresh = false, rescan = false } = {}): Promise<void> {
  if (!token) return Promise.resolve()
  if (reading && !fresh && !rescan) return reading
  const used = token
  const current = send<BridgeState>(`/state${rescan ? '?rescan' : ''}`).then(
    ({ machines, runs }) => {
      if (used !== token || reading !== current) return
      if (agents.get().status !== 'online') remember()
      alertChanges(agents.get().runs, runs)
      agents.set(state => ({ status: 'online', error: '', machines: keep(state.machines, machines), runs: keep(state.runs, runs) }))
    },
    (error: BridgeError) => {
      if (used !== token) return
      if (error.status === 401) return forgetBridge(error.message)
      agents.set({ status: 'offline', error: error.message })
    },
  ).finally(() => { if (reading === current) reading = null; schedule() })
  return reading = current
}

export async function connectBridge(code: string) {
  token = code.trim()
  agents.set({ ...initial, status: 'connecting' })
  await refresh({ rescan: true })
}

/** Ends the access in this tab. Answers still on the way are ignored. */
function drop(error = '') {
  token = ''; reading = null
  drafts.clear()
  clearTimeout(timer)
  agents.set({ ...initial, error })
}
export function forgetBridge(error = '') {
  drop(error)
  try { writeStorage(tokenKey, null) } catch { /* It was not saved. */ }
}

/** Follows the bridge while the workspace is open. */
export function startAgents() {
  active = true
  token = codeIn(readStorage(tokenKey))
  if (token) { agents.set({ status: 'connecting' }); void refresh() }
  const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); else schedule() }
  // Another tab connected, disconnected or ended the session.
  const onStorage = ({ key, newValue }: StorageEvent) => {
    if ((key !== null && key !== tokenKey) || !session.get().remembered) return
    drop()
    token = codeIn(newValue)
    if (token) { agents.set({ status: 'connecting' }); void refresh() }
  }
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('storage', onStorage)
  // Without the drop, the next account of this tab would reach the computers of the last one.
  return () => { active = false; drop(); window.removeEventListener('storage', onStorage); document.removeEventListener('visibilitychange', onVisible) }
}

export async function startRun(request: StartRun): Promise<Run | null> {
  const used = token
  try {
    const run = await send<Run>('/runs', 'POST', request)
    if (used !== token) return null
    agents.set(({ runs }) => ({ runs: [run, ...runs.filter(({ id }) => id !== run.id)] }))
    void refresh({ fresh: true })
    return run
  } catch (error) { notify('error', (error as Error).message); return null }
}

const pathOf = (run: Run) => `/runs/${encodeURIComponent(run.id)}`
export const readOutput = (run: Run) => send<Output>(`${pathOf(run)}/output`)
export const readReview = async (run: Run) => (await send<{ text: string }>(`${pathOf(run)}/review`)).text
async function act(path: string, method: string, body?: unknown) {
  try { await send(path, method, body); return true } catch (error) { notify('error', (error as Error).message); return false } finally { void refresh({ fresh: true }) }
}
export const messageRun = (run: Run, text: string) => act(`${pathOf(run)}/message`, 'POST', { text })
/** Answers the question of `screen`, and gives what the agent shows next. */
export async function pressKey(run: Run, key: AgentKey, screen: string): Promise<Output | null> {
  try { return await send<Output>(`${pathOf(run)}/keys`, 'POST', { key, screen }) } catch (error) { notify('error', (error as Error).message); return null } finally { void refresh({ fresh: true }) }
}
export const stopRun = (run: Run) => act(`${pathOf(run)}/stop`, 'POST')
export const removeRun = (run: Run) => act(pathOf(run), 'DELETE')

/** The latest run of an issue or PR. */
export const findRun = (runs: Run[], kind: RunKind, repo: string, number: number) => runs.find(run => run.kind === kind && run.number === number && run.repo.toLowerCase() === repo.toLowerCase())
