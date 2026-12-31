import type { Checks, CloseReason, Issue, IssueRef, MergeMethod, Pull, PullRef, Repo, RepoDetails, WorkflowLabel } from '../domain/model'
import { labelName, workflow } from '../domain/kanban'
import { mutate, query, rest } from './client'

// 100 is the most labels an issue can have, and the largest page of links.
const repository = 'repository{nameWithOwner}'
const common = `id number title url createdAt updatedAt ${repository} author{login avatarUrl(size:40)} labels(first:100){nodes{id name color}} comments{totalCount}`
const pullRef = `id number title url state isDraft mergedAt ${repository}`
const issueFields = `${common} state stateReason closedByPullRequestsReferences(first:100,includeClosedPrs:true){nodes{${pullRef}}}`
const pullFields = `${common} state isDraft mergedAt baseRefName headRefName headRefOid additions deletions reviewDecision closingIssuesReferences(first:100){nodes{id number title url state ${repository}}}`

type Nodes<T> = { nodes: (T | null)[] | null } | null
type InRepo<T> = Omit<T, 'repo'> & { repository: { nameWithOwner: string } }
type Raw<T> = Omit<InRepo<T>, 'labels' | 'comments' | 'pulls' | 'issues'> & { labels: Nodes<Issue['labels'][number]>; comments: { totalCount: number } }
export type RawIssue = Raw<Issue> & { closedByPullRequestsReferences: Nodes<InRepo<PullRef>> }
export type RawPull = Omit<Raw<Pull>, 'base' | 'head' | 'headOid' | 'review'> & { baseRefName: string; headRefName: string; headRefOid: string; reviewDecision: Pull['review']; closingIssuesReferences: Nodes<InRepo<IssueRef>> }

const list = <T>(nodes: Nodes<T>) => (nodes?.nodes ?? []).filter(node => node !== null)
function inRepo<T extends { repository: { nameWithOwner: string } }>({ repository, ...rest }: T) { return { ...rest, repo: repository.nameWithOwner } }

export function parseIssue({ closedByPullRequestsReferences, labels, comments, ...raw }: RawIssue): Issue {
  return { ...inRepo(raw), labels: list(labels), comments: comments.totalCount, pulls: list(closedByPullRequestsReferences).map(inRepo) }
}
export function parsePull({ closingIssuesReferences, labels, comments, baseRefName, headRefName, headRefOid, reviewDecision, ...raw }: RawPull): Pull {
  return { ...inRepo(raw), labels: list(labels), comments: comments.totalCount, base: baseRefName, head: headRefName, headOid: headRefOid, review: reviewDecision, issues: list(closingIssuesReferences).map(inRepo) }
}

// Reads

export async function fetchViewer(token: string) {
  const { data } = await query<{ viewer: { databaseId: number; login: string; avatarUrl: string } }>('{viewer{databaseId login avatarUrl(size:64)}}', {}, token)
  return { id: data.viewer.databaseId, login: data.viewer.login, avatarUrl: data.viewer.avatarUrl }
}

interface RestRepo { node_id: string; full_name: string; html_url: string; private: boolean; archived: boolean; default_branch: string; has_issues: boolean; permissions?: { push?: boolean } }

/** REST lists repositories about five times faster than GraphQL does. */
export async function fetchRepos(): Promise<Repo[]> {
  const repos: RestRepo[] = []
  for (let page = 1; ; page++) {
    const rows = await rest<RestRepo[]>(`/user/repos?per_page=100&sort=pushed&page=${page}`)
    repos.push(...rows)
    if (rows.length < 100) break
  }
  return repos.filter(repo => !repo.archived).map(repo => ({ id: repo.node_id, name: repo.full_name, url: repo.html_url, isPrivate: repo.private, defaultBranch: repo.default_branch, hasIssues: repo.has_issues, canPush: repo.permissions?.push ?? false }))
}

export interface Page<T> { items: T[]; cursor: string | null; denied: boolean; total: number }

async function search<R, T>(type: 'Issue' | 'PullRequest', text: string, after: string | null, parse: (raw: R) => T): Promise<Page<T>> {
  const { data, denied } = await query<{ search: { issueCount: number; pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: (R | null)[] } }>(
    `query($text:String!,$after:String){search(query:$text,type:ISSUE,first:100,after:$after){issueCount pageInfo{hasNextPage endCursor} nodes{...on ${type}{${type === 'Issue' ? issueFields : pullFields}}}}}`,
    { text, after },
  )
  const { nodes, pageInfo, issueCount } = data.search
  const items = nodes.filter(node => node !== null).map(parse)
  return { items, denied, total: issueCount, cursor: pageInfo.hasNextPage ? pageInfo.endCursor : null }
}
export const searchIssues = (text: string, after: string | null = null) => search<RawIssue, Issue>('Issue', `is:issue archived:false sort:updated-desc ${text}`, after, parseIssue)
export const searchPulls = (text: string, after: string | null = null) => search<RawPull, Pull>('PullRequest', `is:pr archived:false sort:updated-desc ${text}`, after, parsePull)

/** Follows every page. GitHub stops a search at 1000 results. */
export async function searchAll<T>(find: (text: string, after: string | null) => Promise<Page<T>>, text: string, onPage: (items: T[]) => void) {
  let cursor: string | null = null, denied = false, count = 0, total = 0
  do {
    const page: Page<T> = await find(text, cursor)
    onPage(page.items)
    count += page.items.length; total = page.total; denied ||= page.denied; cursor = page.cursor
  } while (cursor)
  return { denied, truncated: total > 1000, complete: count >= total }
}

const detailFields = `nameWithOwner mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed viewerDefaultMergeMethod ${workflow.map((status, index) => `l${index}:label(name:"${labelName(status)}"){id}`).join(' ')}`
type RawDetails = { nameWithOwner: string; mergeCommitAllowed: boolean; squashMergeAllowed: boolean; rebaseMergeAllowed: boolean; viewerDefaultMergeMethod: MergeMethod } & Record<`l${number}`, { id: string } | null>

const chunk = <T>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size))

export async function fetchDetails(repoIds: string[]): Promise<Record<string, RepoDetails>> {
  const pages = await Promise.all(chunk(repoIds, 20).map(ids => query<{ nodes: (RawDetails | null)[] }>(`query($ids:[ID!]!){nodes(ids:$ids){...on Repository{${detailFields}}}}`, { ids })))
  return Object.fromEntries(pages.flatMap(page => page.data.nodes).filter(node => node !== null).map(raw => {
    const methods = ([['SQUASH', raw.squashMergeAllowed], ['MERGE', raw.mergeCommitAllowed], ['REBASE', raw.rebaseMergeAllowed]] as const).filter(([, allowed]) => allowed).map(([method]) => method)
    const labels = Object.fromEntries(workflow.map((status, index) => [status, raw[`l${index}`]?.id]).filter(([, id]) => id)) as RepoDetails['labels']
    return [raw.nameWithOwner, { methods, defaultMethod: methods.includes(raw.viewerDefaultMergeMethod) ? raw.viewerDefaultMergeMethod : methods[0] ?? 'MERGE', labels }]
  }))
}

export async function fetchChecks(pullIds: string[]): Promise<Record<string, Checks>> {
  type Raw = { id: string; headRefOid: string; mergeable: Checks['mergeable']; mergeStateStatus: string; statusCheckRollup: { state: Checks['ci'] } | null }
  const pages = await Promise.all(chunk(pullIds, 25).map(ids => query<{ nodes: (Raw | null)[] }>('query($ids:[ID!]!){nodes(ids:$ids){...on PullRequest{id headRefOid mergeable mergeStateStatus statusCheckRollup{state}}}}', { ids })))
  return Object.fromEntries(pages.flatMap(page => page.data.nodes).filter(node => node !== null).map(raw => [raw.id, { head: raw.headRefOid, mergeable: raw.mergeable, mergeState: raw.mergeStateStatus, ci: raw.statusCheckRollup?.state ?? null }]))
}

/** The current state of items after a failed action; those that no longer exist are absent. */
export async function fetchItems(ids: string[]) {
  const { data } = await query<{ nodes: ((RawIssue | RawPull) & { __typename: string } | null)[] }>(`query($ids:[ID!]!){nodes(ids:$ids){__typename ...on Issue{${issueFields}} ...on PullRequest{${pullFields.replace('state ', 'pullState:state ')}}}}`, { ids })
  const issues: Issue[] = [], pulls: Pull[] = []
  for (const node of data.nodes) {
    if (!node) continue
    const { __typename, ...raw } = node
    if (__typename === 'Issue') issues.push(parseIssue(raw as RawIssue))
    else { const { pullState, ...pull } = raw as RawPull & { pullState: Pull['state'] }; pulls.push(parsePull({ ...pull, state: pullState })) }
  }
  return { issues, pulls }
}

// Writes. Each one is a single request that returns the new state of the item.

/** Adds or removes labels instead of replacing the set, so labels changed elsewhere survive. */
async function changeLabels(id: string, action: 'add' | 'remove', labelIds: string[]) {
  const name = action === 'add' ? 'addLabelsToLabelable' : 'removeLabelsFromLabelable'
  const data = await mutate<{ result: { issue: RawIssue } }>(`mutation($id:ID!,$labelIds:[ID!]!){result:${name}(input:{labelableId:$id,labelIds:$labelIds}){issue:labelable{...on Issue{${issueFields}}}}}`, { id, labelIds })
  return parseIssue(data.result.issue)
}
export const addLabels = (id: string, labelIds: string[]) => changeLabels(id, 'add', labelIds)
export const removeLabels = (id: string, labelIds: string[]) => changeLabels(id, 'remove', labelIds)

export async function closeIssue(id: string, reason: CloseReason) {
  const data = await mutate<{ closeIssue: { issue: RawIssue } }>(`mutation($id:ID!,$reason:IssueClosedStateReason!){closeIssue(input:{issueId:$id,stateReason:$reason}){issue{${issueFields}}}}`, { id, reason })
  return parseIssue(data.closeIssue.issue)
}
export async function reopenIssue(id: string) {
  const data = await mutate<{ reopenIssue: { issue: RawIssue } }>(`mutation($id:ID!){reopenIssue(input:{issueId:$id}){issue{${issueFields}}}}`, { id })
  return parseIssue(data.reopenIssue.issue)
}
export async function createIssue(repositoryId: string, title: string, body: string) {
  const data = await mutate<{ createIssue: { issue: RawIssue } }>(`mutation($repositoryId:ID!,$title:String!,$body:String!){createIssue(input:{repositoryId:$repositoryId,title:$title,body:$body}){issue{${issueFields}}}}`, { repositoryId, title, body })
  return parseIssue(data.createIssue.issue)
}
export async function linkPull(issueId: string, pullId: string) {
  const data = await mutate<{ addCloseIssueReferences: { issue: RawIssue } }>(`mutation($issueId:ID!,$pullIds:[ID!]!){addCloseIssueReferences(input:{issueId:$issueId,pullRequestIds:$pullIds}){issue{${issueFields}}}}`, { issueId, pullIds: [pullId] })
  return parseIssue(data.addCloseIssueReferences.issue)
}
/** GitHub ignores links that come from the PR text ("Closes #1"); `fromText` reports that case. */
export async function unlinkPull(issueId: string, pullId: string) {
  type Raw = RawIssue & { fromText: { nodes: { id: string }[] } }
  const data = await mutate<{ removeCloseIssueReferences: { issue: Raw } }>(`mutation($issueId:ID!,$pullIds:[ID!]!){removeCloseIssueReferences(input:{issueId:$issueId,pullRequestIds:$pullIds}){issue{${issueFields} fromText:closedByPullRequestsReferences(first:100,includeClosedPrs:true,excludeUserLinked:true){nodes{id}}}}}`, { issueId, pullIds: [pullId] })
  const { fromText, ...issue } = data.removeCloseIssueReferences.issue
  return { issue: parseIssue(issue), fromText: fromText.nodes.some(node => node.id === pullId) }
}
/** `expectedHeadOid` makes GitHub refuse the merge if the branch got commits not seen here. */
export async function mergePull(pull: Pull, method: MergeMethod) {
  const data = await mutate<{ mergePullRequest: { pullRequest: RawPull } }>(`mutation($id:ID!,$method:PullRequestMergeMethod!,$head:GitObjectID!){mergePullRequest(input:{pullRequestId:$id,mergeMethod:$method,expectedHeadOid:$head}){pullRequest{${pullFields}}}}`, { id: pull.id, method, head: pull.headOid })
  return parsePull(data.mergePullRequest.pullRequest)
}
/** A comment, never an approval, tied to the commit that was read even if the branch moved on. */
export async function addReview(id: string, body: string, commit: string) {
  const data = await mutate<{ addPullRequestReview: { pullRequestReview: { pullRequest: RawPull } } }>(`mutation($id:ID!,$body:String!,$commit:GitObjectID!){addPullRequestReview(input:{pullRequestId:$id,event:COMMENT,body:$body,commitOID:$commit}){pullRequestReview{pullRequest{${pullFields}}}}}`, { id, body, commit })
  return parsePull(data.addPullRequestReview.pullRequestReview.pullRequest)
}
const pullMutation = (name: string) => async (id: string) => {
  const data = await mutate<{ result: { pullRequest: RawPull } }>(`mutation($id:ID!){result:${name}(input:{pullRequestId:$id}){pullRequest{${pullFields}}}}`, { id })
  return parsePull(data.result.pullRequest)
}
export const closePull = pullMutation('closePullRequest')
export const reopenPull = pullMutation('reopenPullRequest')
export const markReady = pullMutation('markPullRequestReadyForReview')
export const markDraft = pullMutation('convertPullRequestToDraft')

export async function createLabels(repositoryId: string, missing: WorkflowLabel[]) {
  const colors: Record<WorkflowLabel, string> = { backlog: '8d93a8', ready: '38bdf8', 'in-progress': 'fbbf24' }
  const steps = missing.map((status, index) => `l${index}:createLabel(input:{repositoryId:$repositoryId,name:"${labelName(status)}",color:"${colors[status]}"}){label{id}}`)
  const data = await mutate<Record<string, { label: { id: string } }>>(`mutation($repositoryId:ID!){${steps.join(' ')}}`, { repositoryId })
  return Object.fromEntries(missing.map((status, index) => [status, data[`l${index}`]!.label.id])) as RepoDetails['labels']
}
