import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { bridgePort, defaultOrigins } from '../src/agents/protocol.ts'
import { connectHc } from './hc.ts'
import { spaceFinder } from './herdr.ts'
import { createRuns } from './runs.ts'
import { createBridge } from './server.ts'

function readToken(file: string) {
  try { return /^[\w-]{43}$/.exec(readFileSync(file, 'utf8').trim())?.[0] } catch { /* First time. */ }
}
/** Made once, and readable only by the person, so that the dashboard stays connected between restarts. */
function saveToken(file: string, token: string) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  // A new file, because the mode does not apply to one that exists.
  rmSync(file, { force: true })
  writeFileSync(file, `${token}\n`, { mode: 0o600, flag: 'wx' })
}

/** Without the scheme, `localhost:3000` reads as an address whose origin is "null", which any sandboxed page can have. */
function readOrigin(value: string) {
  const url = URL.canParse(value) ? new URL(value) : null
  if (url?.protocol === 'https:' || url?.protocol === 'http:') return url.origin
  console.error(`Origem inválida: ${value}. Use o endereço completo, como https://exemplo.com.`)
  process.exit(1)
}

const { values } = parseArgs({ options: { origin: { type: 'string', multiple: true, default: [] }, root: { type: 'string', multiple: true, default: [] }, 'new-code': { type: 'boolean', default: false }, 'no-herdr': { type: 'boolean', default: false } } })
const origins = [...defaultOrigins, ...values.origin.map(readOrigin)]
const file = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'github-kanban', 'bridge-token')
const saved = values['new-code'] ? undefined : readToken(file), token = saved ?? randomBytes(32).toString('base64url')
createBridge({ runs: createRuns(connectHc(), values.root.map(folder => resolve(folder)), values['no-herdr'] ? undefined : spaceFinder()), token, origins, port: bridgePort })
  .on('error', (error: NodeJS.ErrnoException) => { console.error(`O bridge não iniciou: ${error.code === 'EADDRINUSE' ? `a porta ${bridgePort} está em uso. Se for outro bridge, encerre-o antes: ele continua com o código antigo.` : error.message}`); process.exit(1) })
  .listen(bridgePort, '127.0.0.1', () => {
    // Only now: a bridge that is still running would keep the old code.
    if (!saved) saveToken(file, token)
    console.log(`Bridge em http://127.0.0.1:${bridgePort}\nOrigens: ${origins.join(', ')}\n\nCódigo de conexão (dá acesso aos agentes deste computador, não compartilhe):\n${token}`)
  })
