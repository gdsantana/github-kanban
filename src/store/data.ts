import type { Issue, IssueRef, Pull, PullRef, Repo, RepoDetails } from '../domain/model'

export interface Data { repos: Repo[]; details: Record<string, RepoDetails>; issues: Record<string, Issue>; pulls: Record<string, Pull> }
export const emptyData: Data = { repos: [], details: {}, issues: {}, pulls: {} }

export const toPullRef = ({ id, repo, number, title, url, state, isDraft, mergedAt }: PullRef): PullRef => ({ id, repo, number, title, url, state, isDraft, mergedAt })
export const toIssueRef = ({ id, repo, number, title, url, state }: IssueRef): IssueRef => ({ id, repo, number, title, url, state })

export function withRef<T extends { id: string }>(refs: T[], ref: T, linked: boolean) {
  const index = refs.findIndex(item => item.id === ref.id)
  if (!linked) return index < 0 ? refs : refs.filter(item => item.id !== ref.id)
  return index < 0 ? [...refs, ref] : refs.with(index, ref)
}

/**
 * Stores items that came from GitHub. A link is present on both the issue and the PR, and only one
 * of the two may have arrived, so the other side is brought in line with it.
 */
export function upsert(data: Data, { issues = [], pulls = [] }: { issues?: Issue[]; pulls?: Pull[] }): Data {
  if (!issues.length && !pulls.length) return data
  const next = { ...data, issues: { ...data.issues }, pulls: { ...data.pulls } }
  for (const issue of issues) next.issues[issue.id] = issue
  for (const pull of pulls) next.pulls[pull.id] = pull
  const freshIssues = new Set(issues.map(issue => issue.id)), freshPulls = new Set(pulls.map(pull => pull.id))
  for (const issue of issues) for (const pull of Object.values(next.pulls)) {
    if (freshPulls.has(pull.id)) continue
    const linked = issue.pulls.some(ref => ref.id === pull.id)
    if (linked || pull.issues.some(ref => ref.id === issue.id)) next.pulls[pull.id] = { ...next.pulls[pull.id]!, issues: withRef(next.pulls[pull.id]!.issues, toIssueRef(issue), linked) }
  }
  for (const pull of pulls) for (const issue of Object.values(next.issues)) {
    if (freshIssues.has(issue.id)) continue
    const linked = pull.issues.some(ref => ref.id === issue.id)
    if (linked || issue.pulls.some(ref => ref.id === pull.id)) next.issues[issue.id] = { ...next.issues[issue.id]!, pulls: withRef(next.issues[issue.id]!.pulls, toPullRef(pull), linked) }
  }
  return next
}

export function patchIssue(data: Data, id: string, change: Partial<Issue>) {
  const issue = data.issues[id]
  return issue ? upsert(data, { issues: [{ ...issue, ...change }] }) : data
}
export function patchPull(data: Data, id: string, change: Partial<Pull>) {
  const pull = data.pulls[id]
  return pull ? upsert(data, { pulls: [{ ...pull, ...change }] }) : data
}
export function setLink(data: Data, issueId: string, pullId: string, linked: boolean) {
  const issue = data.issues[issueId], pull = data.pulls[pullId]
  if (!issue) return data
  const ref = pull ?? issue.pulls.find(item => item.id === pullId)
  return ref ? patchIssue(data, issueId, { pulls: withRef(issue.pulls, toPullRef(ref), linked) }) : data
}
export function remove(data: Data, kind: 'issues' | 'pulls', ids: string[]) {
  if (!ids.length) return data
  const items = { ...data[kind] }
  for (const id of ids) delete items[id]
  return { ...data, [kind]: items }
}
