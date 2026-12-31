/** What the dashboard and the bridge (bridge/server.ts) say to each other. */
export const bridgePort = 4319
/** Not the ports of Vite: another project on the same address would read the tokens that the browser saved for this one. */
export const devPort = 5319, previewPort = 5320
/** Where `npm run dev` and `npm run preview` open. The bridge needs `--origin` for any other address. */
export const defaultOrigins = [devPort, previewPort].flatMap(port => [`http://localhost:${port}`, `http://127.0.0.1:${port}`])
export const agentNames = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' } as const
export type AgentId = keyof typeof agentNames

/** OpenCode has no reviewer of its own for commands: `--auto` would approve all of them. */
export const canApprove = (agent: AgentId) => agent !== 'opencode'

/** Keys that the dashboard can press in the terminal of an agent. */
export const agentKeys = { up: '↑', down: '↓', enter: 'Enter', esc: 'Esc' } as const
export type AgentKey = keyof typeof agentKeys

/** `develop` works on an issue; `review` reads a pull request. */
export type RunKind = 'develop' | 'review'
/** `auto` lets the agent's own reviewer approve commands; `ask` stops and waits for a person. */
export type Approval = 'auto' | 'ask'

export interface Machine {
  /** `local` is the computer that runs the bridge. The others are the names in `hc machine ls`. */
  id: string
  name: string
  online: boolean
  problem: string | null
  agents: AgentId[]
  /** Repositories cloned there, as `owner/name`. */
  repos: string[]
  /** It is still looking for agents and repositories, so the lists may be old or empty. */
  scanning: boolean
}

export type RunState = 'starting' | 'working' | 'blocked' | 'idle' | 'error' | 'ended' | 'failed'
export const isLive = (state: RunState) => state !== 'ended' && state !== 'failed'

export interface Run {
  /** Address of its terminal in hc, such as `t7` or `desktop/t7`. */
  id: string
  kind: RunKind
  repo: string
  number: number
  agent: AgentId
  machine: string
  state: RunState
  /** What the agent says that it is doing. */
  message: string
  folder: string
  /** The commit of the PR that a review reads. */
  commit: string | null
  startedAt: number
  endedAt: number | null
}

/** `screen` names what an agent that waits for an answer shows now. A key only counts for the screen that the person saw. */
export interface Output { text: string; screen: string }
export interface BridgeState { machines: Machine[]; runs: Run[] }
export interface StartRun { kind: RunKind; repo: string; number: number; machine: string; agent: AgentId; /** A review does not use it: it runs without anything to approve. */ approval: Approval; /** Lets the agent push and open the PR. A review is only posted by the person, in the dashboard. */ publish: boolean; note: string }
