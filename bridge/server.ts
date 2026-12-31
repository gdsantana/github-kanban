import { timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import { sign } from '../src/agents/sign.ts'
import { HcError } from './hc.ts'
import { BridgeError, parseStart, type Runs } from './runs.ts'

const hcMessages: Record<string, string> = {
  blocked: 'O agente está esperando uma permissão. Responda no terminal dele.',
  name_taken: 'Já existe um terminal com este nome.',
  machine_unknown: 'Este computador não está mais no hc.',
}

async function readBody(request: IncomingMessage) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request as AsyncIterable<Buffer>) {
    if ((size += chunk.length) > 32_768) throw new BridgeError(413, 'Pedido grande demais.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

async function route(request: IncomingMessage, body: string, runs: Runs): Promise<unknown> {
  const read = () => {
    if (!request.headers['content-type']?.startsWith('application/json')) throw new BridgeError(415, 'Envie JSON.')
    try { return JSON.parse(body) as Record<string, unknown> | null } catch { throw new BridgeError(400, 'JSON inválido.') }
  }
  const url = new URL(request.url ?? '/', 'http://bridge'), method = request.method
  if (url.pathname === '/state' && method === 'GET') {
    if (url.searchParams.has('rescan')) runs.rescan()
    return runs.state()
  }
  if (url.pathname === '/runs' && method === 'POST') return runs.start(parseStart(read()))
  const [, encoded, action] = /^\/runs\/([^/]+)(?:\/(output|review|message|keys|stop))?$/.exec(url.pathname) ?? []
  if (encoded) {
    let id: string
    try { id = decodeURIComponent(encoded) } catch { throw new BridgeError(400, 'Pedido inválido.') }
    if (action === 'output' && method === 'GET') return runs.output(id)
    if (action === 'review' && method === 'GET') return { text: await runs.review(id) }
    if (action === 'message' && method === 'POST') { await runs.send(id, read()?.text); return {} }
    if (action === 'keys' && method === 'POST') { const body = read(); return runs.press(id, body?.key, body?.screen) }
    if (action === 'stop' && method === 'POST') { await runs.stop(id); return {} }
    if (!action && method === 'DELETE') { await runs.remove(id); return {} }
  }
  throw new BridgeError(404, 'Rota desconhecida.')
}

/** How long a signed request is worth. Within that time, its number is kept so that it works only once. */
const life = 60_000

export function createBridge({ runs, token, origins, port }: { runs: Runs; token: string; origins: string[]; port: number }) {
  // A new start forgets the numbers already used, so it takes nothing that was signed before it.
  const used = new Map<string, number>(), started = Date.now()
  /** The number of the request and whether it may be used, or null when the signature is wrong. */
  async function check({ headers: { authorization = '' }, method = '', url = '' }: IncomingMessage, body: string) {
    const [, time = '', nonce = '', signature = ''] = /^Bridge (\d{13})\.([\w-]{16,64})\.([0-9a-f]{64})$/.exec(authorization) ?? []
    if (!signature) return null
    if (!timingSafeEqual(Buffer.from(signature), Buffer.from(await sign(token, 'request', time, nonce, method, url, body)))) return null
    for (const [old, at] of used) if (Date.now() - at > 2 * life) used.delete(old)
    const valid = !used.has(nonce) && Number(time) >= started && Math.abs(Date.now() - Number(time)) <= life
    used.set(nonce, Date.now())
    return { nonce, valid }
  }

  return createServer((request, response) => {
    /** With the number of the request, the answer proves that it comes from the program that has the code. */
    const reply = async (status: number, body: unknown, nonce?: string) => {
      const text = JSON.stringify(body)
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...(nonce ? { 'X-Bridge-Proof': await sign(token, 'answer', nonce, String(status), text) } : {}) })
      response.end(text)
    }
    const { host, origin } = request.headers
    // A site can point its own domain to 127.0.0.1, but the browser still sends that domain as the host.
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return void reply(403, { error: 'Host não permitido.' })
    if (origin !== undefined) {
      if (!origins.includes(origin)) return void reply(403, { error: 'Origem não permitida.' })
      response.setHeader('Access-Control-Allow-Origin', origin)
      response.setHeader('Access-Control-Expose-Headers', 'X-Bridge-Proof')
      response.setHeader('Vary', 'Origin')
    }
    if (request.method === 'OPTIONS') {
      response.writeHead(204, { 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'GET, POST, DELETE', 'Access-Control-Max-Age': '600' })
      return void response.end()
    }
    const answer = async () => {
      let nonce: string | null = null
      try {
        const body = await readBody(request)
        const checked = await check(request, body)
        if (!checked) return await reply(401, { error: 'Código de conexão inválido.' })
        nonce = checked.nonce
        if (!checked.valid) throw new BridgeError(409, 'O pedido venceu ou já foi usado. Tente de novo.')
        await reply(200, await route(request, body, runs), nonce)
      } catch (error) {
        const proof = nonce ?? undefined
        if (error instanceof BridgeError) return reply(error.status, { error: error.message }, proof)
        if (error instanceof HcError) return reply(502, { error: hcMessages[error.kind] ?? error.message }, proof)
        console.error(error)
        await reply(500, { error: 'O bridge falhou. Veja o terminal dele.' }, proof)
      }
    }
    // Only a connection that already closed gets here.
    answer().catch(() => response.destroy())
  })
}
