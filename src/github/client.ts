export class GitHubError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

interface GraphQLError { type?: string; message: string; path?: (string | number)[] }

const api = 'https://api.github.com'
let token = ''
export function setToken(value: string) { token = value }

function statusMessage(response: Response) {
  if (response.status === 401) return 'Token inválido ou expirado. Conecte novamente.'
  if (response.status === 403 || response.status === 429) {
    const reset = response.headers.get('x-ratelimit-reset')
    if (response.headers.get('x-ratelimit-remaining') === '0' && reset) return `Limite de consultas do GitHub atingido. Volta às ${new Date(Number(reset) * 1000).toLocaleTimeString()}.`
    return 'O GitHub recusou o acesso. Confira as permissões do token.'
  }
  if (response.status === 404) return 'O GitHub não encontrou o recurso. Confira os repositórios liberados no token.'
  return 'O GitHub não concluiu a operação. Tente novamente.'
}

async function send(path: string, init: RequestInit = {}, credential = token): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(`${api}${path}`, {
      ...init,
      signal: AbortSignal.timeout(30_000),
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${credential}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    })
  } catch {
    throw new GitHubError(0, 'Sem resposta do GitHub. Verifique sua conexão.')
  }
  if (!response.ok) throw new GitHubError(response.status, statusMessage(response))
  return response.json()
}

export async function rest<T>(path: string) { return await send(path) as T }

function graphqlError({ type, message }: GraphQLError) {
  if (type === 'RATE_LIMITED') return new GitHubError(429, 'Limite de consultas do GitHub atingido. Aguarde alguns minutos.')
  if (type === 'FORBIDDEN' || /not accessible by personal access token/i.test(message)) return new GitHubError(403, 'O token não tem permissão para esta ação. Issues e Pull requests precisam de Read and write; merge também precisa de Contents: Read and write.')
  if (type === 'NOT_FOUND') return new GitHubError(404, 'O item não existe mais no GitHub ou o token não tem acesso a ele.')
  // The remaining messages explain a rule of the repository, such as a required review.
  return new GitHubError(422, `O GitHub recusou: ${message}`)
}

/** Fields the token cannot read come back null, with their errors, next to valid data. */
export async function query<T>(document: string, variables: Record<string, unknown> = {}, credential?: string): Promise<{ data: T; denied: boolean }> {
  const body = await send('/graphql', { method: 'POST', body: JSON.stringify({ query: document, variables }) }, credential) as { data?: T | null; errors?: GraphQLError[] }
  const errors = body.errors ?? []
  const fatal = errors.find(error => error.type === 'RATE_LIMITED') ?? (body.data ? undefined : errors[0])
  if (fatal || !body.data) throw fatal ? graphqlError(fatal) : new GitHubError(502, 'O GitHub respondeu sem dados. Tente novamente.')
  return { data: body.data, denied: errors.length > 0 }
}

/** A mutation document may hold several steps, so any error means that it did not fully happen. */
export async function mutate<T>(document: string, variables: Record<string, unknown>): Promise<T> {
  const body = await send('/graphql', { method: 'POST', body: JSON.stringify({ query: document, variables }) }) as { data?: T | null; errors?: GraphQLError[] }
  if (body.errors?.length) throw graphqlError(body.errors[0]!)
  if (!body.data) throw new GitHubError(502, 'O GitHub respondeu sem dados. Sincronize para conferir o resultado.')
  return body.data
}
