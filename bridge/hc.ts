import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'

/** The part of an hc terminal that the bridge reads. `hc schema` describes all of it. */
export interface Terminal {
  address: string
  cwd: string
  state: string
  labels: Record<string, string>
  status: { state: string; msg?: string } | null
  /** When the word of the status last changed. */
  status_ms?: number | null
  created_ms: number
  finished_ms: number | null
  exit_code: number | null
  reason: string | null
}
export interface HcMachine { name: string; host: string; state: string; why?: string | null }
export interface ExecResult { code: number | null; stdout: string; stderr: string; timed_out: boolean }

export class HcError extends Error {
  kind: string
  constructor(kind: string, message: string) { super(message); this.kind = kind }
}

export type Call = <T>(method: string, params?: Record<string, unknown>, timeoutMs?: number) => Promise<T>

/** One `hc connect` process, which speaks JSON-RPC with one message on each line. It is started again when it ends. */
export function connectHc(command = 'hc'): Call {
  let child: ChildProcessWithoutNullStreams | null = null, next = 1
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()

  function open() {
    // Without this the agents would be children of the terminal that runs the bridge, and end with it.
    const { HC_TERMINAL_ID: _, ...env } = process.env
    const process_ = spawn(command, ['connect'], { env })
    const end = (error: Error) => {
      if (child !== process_) return
      child = null
      for (const { reject } of pending.values()) reject(error)
      pending.clear()
    }
    process_.on('error', () => end(new HcError('unavailable', 'O hc não está instalado ou não está no PATH deste computador.')))
    process_.on('close', () => end(new HcError('unavailable', `A conexão com o hc terminou. ${reason}`.trim())))
    process_.stdin.on('error', () => { /* The close handler reports it. */ })
    let reason = ''
    createInterface({ input: process_.stderr }).on('line', line => { try { reason = JSON.parse(line).error.message } catch { /* Not the final error. */ } })
    createInterface({ input: process_.stdout }).on('line', line => {
      let message: { id?: number; result?: unknown; error?: { message: string; data?: { kind?: string; message?: string } } }
      try { message = JSON.parse(line) } catch { return }
      const request = message.id === undefined ? undefined : pending.get(message.id)
      if (!request) return
      if (message.error) request.reject(new HcError(message.error.data?.kind ?? 'error', message.error.data?.message ?? message.error.message))
      else request.resolve(message.result)
    })
    return process_
  }

  return (method, params = {}, timeoutMs = 30_000) => new Promise((resolve, reject) => {
    child ??= open()
    const id = next++
    const settle = () => { clearTimeout(timer); pending.delete(id) }
    const timer = setTimeout(() => { settle(); reject(new HcError('timeout', 'O hc não respondeu a tempo.')) }, timeoutMs)
    pending.set(id, { resolve: value => { settle(); resolve(value as never) }, reject: error => { settle(); reject(error) } })
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
  })
}
