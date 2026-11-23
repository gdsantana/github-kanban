import type { Issue, PullRequest } from '../domain/kanban'
export class GitHubError extends Error { constructor(public status: number, message: string) { super(message) } }
let token = ''
export function setToken(value: string) { token = value }
export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response
  try { response = await fetch(`https://api.github.com${path}`, { ...init, headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } }) }
  catch { throw new GitHubError(0, 'Sem conexão com o GitHub. Verifique sua rede e tente novamente.') }
  if (!response.ok) {
    const reset = response.headers.get('x-ratelimit-reset')
    throw new GitHubError(response.status, response.status === 401 ? 'Token inválido ou expirado. Conecte novamente.' : response.status === 403 || response.status === 429 ? `Acesso recusado ou limite de consultas atingido.${reset ? ` Tente após ${new Date(Number(reset) * 1000).toLocaleTimeString()}.` : ' Verifique as permissões do token.'}` : response.status === 404 ? 'Recurso indisponível. Verifique os repositórios autorizados pelo token.' : 'O GitHub não concluiu a operação. Sincronize e tente novamente.')
  }
  return response.status === 204 ? undefined as T : response.json()
}
export async function paginate<T>(path: string): Promise<T[]> {
  const result: T[] = []
  for (let page = 1; ; page++) { const rows = await request<T[]>(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`); result.push(...rows); if (rows.length < 100) return result }
}
export interface Repository { id: number; full_name: string; html_url: string }
interface Connection<T> { nodes: T[]; pageInfo: { hasNextPage: boolean; endCursor: string } }
async function graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const response = await request<{ data: T; errors?: unknown[] }>('/graphql', { method: 'POST', body: JSON.stringify({ query, variables }) })
  if (response.errors?.length) throw new GitHubError(403, 'Não foi possível verificar vínculos de PR. Verifique as permissões Issues e Pull requests e sincronize.')
  return response.data
}
export async function linkedPRs(repo: string, number: number): Promise<PullRequest[]> {
  const [owner, name] = repo.split('/'); const result: PullRequest[] = []; let after: string | null = null
  do {
    const data: { repository: { issue: { closedByPullRequestsReferences: Connection<PullRequest> } } } = await graphql(`query($owner:String!,$name:String!,$number:Int!,$after:String){repository(owner:$owner,name:$name){issue(number:$number){closedByPullRequestsReferences(first:100,after:$after,includeClosedPrs:true){nodes{number url state mergedAt isDraft} pageInfo{hasNextPage endCursor}}}}}`, { owner, name, number, after })
    const connection = data.repository.issue.closedByPullRequestsReferences; result.push(...connection.nodes); after = connection.pageInfo.hasNextPage ? connection.pageInfo.endCursor : null
  } while (after)
  return result
}
export async function loadIssues(repo: string): Promise<Issue[]> {
  const rows = await paginate<{ number: number; title: string; html_url: string; state: string; labels: { name: string }[]; pull_request?: unknown }>(`/repos/${repo}/issues?state=all`)
  const issues: Issue[] = []
  // Sequential association queries avoid bursts against GitHub's secondary limits.
  for (const row of rows.filter(row => !row.pull_request)) issues.push({ id: `${repo}#${row.number}`, repo, number: row.number, title: row.title, url: row.html_url, state: row.state === 'closed' ? 'CLOSED' : 'OPEN', labels: row.labels.map(label => label.name), prs: await linkedPRs(repo, row.number) })
  return issues
}
