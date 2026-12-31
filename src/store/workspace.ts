import * as api from '../github/api'
import { GitHubError } from '../github/client'
import { issuesClosedByMerge, isWorkflowLabel, labelName, workflow } from '../domain/kanban'
import type { Checks, CloseReason, Issue, MergeMethod, Pull, Repo, WorkflowLabel } from '../domain/model'
import { readSnapshot, writeSnapshot } from './cache'
import { createStore } from './createStore'
import { emptyData, patchIssue, patchPull, remove, setLink, toIssueRef, toPullRef, upsert, withRef, type Data } from './data'
import { assignTones, includes, preferences, scopeOf } from './preferences'
import { disconnect, mayStoreData, session } from './session'
import { dismiss, notify, toasts, type Toast } from './toasts'

type Change = (data: Data) => Data
interface Pending { keys: string[]; apply: Change }

interface Workspace {
  /** What GitHub confirmed. */
  base: Data
  /** `base` with the actions that GitHub has not confirmed yet on top. This is what the screens show. */
  data: Data
  pending: Pending[]
  checks: Record<string, Checks>
  /** Which lists had a first answer, from the cache or from GitHub. */
  ready: { repos: boolean; issues: boolean; pulls: boolean; closed: boolean }
  syncing: 'full' | 'delta' | null
  syncedAt: number | null
  error: string
  warning: string
  /** Next page of closed issues for each search. */
  closedCursors: Record<string, string>
  loadingClosed: boolean
}

const initial: Workspace = { base: emptyData, data: emptyData, pending: [], checks: {}, ready: { repos: false, issues: false, pulls: false, closed: false }, syncing: null, syncedAt: null, error: '', warning: '', closedCursors: {}, loadingClosed: false }
export const workspace = createStore<Workspace>(initial)

/** Grows when the account changes; answers from an earlier one are dropped. */
let epoch = 0
/** For work with several steps: without it, the next step would run with the token of another account. */
function assertSession(started: number) { if (epoch !== started) throw new Error('A sessão terminou.') }
/** When each item last changed here, to tell answers that were already on their way. */
const touched = new Map<string, number>()
const queues = new Map<string, Promise<unknown>>()
/** Search qualifiers already loaded in full. */
let covered = new Set<string>()
/** Searches whose older closed issues were asked for in this session. */
const extended = new Set<string>()

const project = (base: Data, pending: Pending[]) => pending.reduce((data, { apply }) => apply(data), base)
function commit(change: Change) { workspace.set(({ base, pending }) => { const next = change(base); return next === base ? {} : { base: next, data: project(next, pending) } }) }

// Actions

/** Shows the result at once, sends it to GitHub, and takes it back if GitHub refuses. */
async function act(keys: string[], apply: Change, send: () => Promise<Change>, failure: string, recover?: Toast['action']): Promise<boolean> {
  const started = epoch
  const entry: Pending = { keys, apply }
  workspace.set(({ base, pending }) => { const next = [...pending, entry]; return { pending: next, data: project(base, next) } })
  const settle = (change?: Change) => workspace.set(({ base, pending }) => {
    const next = pending.filter(item => item !== entry), confirmed = change ? change(base) : base
    return { pending: next, base: confirmed, data: project(confirmed, next) }
  })
  // Actions on the same item go one at a time, in the order they were made.
  const turn = Promise.all(keys.map(key => queues.get(key))).then(() => { assertSession(started); return send() })
  const done = turn.then(() => {}, () => {})
  for (const key of keys) queues.set(key, done)
  try {
    const change = await turn
    if (epoch !== started) return false
    for (const key of keys) touched.set(key, Date.now())
    settle(change)
    return true
  } catch (error) {
    if (epoch !== started) return false
    settle()
    if (expired(error)) return false
    // Without an answer, the action may have happened: neither result can be promised.
    const unknown = error instanceof GitHubError && error.status === 0
    notify('error', unknown ? `${error.message} A última ação pode não ter sido feita.` : `${failure} ${(error as Error).message}`, recover)
    void refetch(keys)
    if (unknown) void sync('delta')
    return false
  } finally {
    for (const key of keys) if (queues.get(key) === done) queues.delete(key)
  }
}

/** After a failure, the item may have changed on GitHub: a stale copy is a common cause. */
async function refetch(keys: string[]) {
  const started = epoch, startedAt = Date.now(), ids = keys.filter(key => !key.startsWith('draft:'))
  if (!ids.length) return
  try {
    const found = await api.fetchItems(ids)
    if (epoch !== started) return
    const exists = new Set([...found.issues, ...found.pulls].map(item => item.id)), gone = ids.filter(id => !exists.has(id) && !changedSince(id, startedAt))
    receive(found, startedAt)
    commit(data => remove(remove(data, 'issues', gone), 'pulls', gone))
  } catch { /* The next sync corrects it. */ }
}

function expired(error: unknown) {
  if (!(error instanceof GitHubError && error.status === 401)) return false
  resetWorkspace()
  disconnect(error.message)
  return true
}

const now = () => new Date().toISOString()
const store = (issue: Issue): Change => data => upsert(data, { issues: [issue] })
const storePull = (pull: Pull): Change => data => upsert(data, { pulls: [pull] })

async function detailsOf(repoName: string) {
  const started = epoch, { base } = workspace.get()
  if (base.details[repoName]) return base.details[repoName]
  const repo = base.repos.find(item => item.name === repoName) ?? (await loadRepos()).find(item => item.name === repoName)
  assertSession(started)
  if (!repo) throw new Error('O token não tem acesso a este repositório.')
  const details = await api.fetchDetails([repo.id])
  assertSession(started)
  commit(data => ({ ...data, details: { ...data.details, ...details } }))
  return details[repoName]!
}

export function moveIssue(issue: Issue, target: WorkflowLabel) {
  const reopen = issue.state === 'CLOSED', started = epoch
  const apply: Change = data => {
    const current = data.issues[issue.id]
    if (!current) return data
    return patchIssue(data, issue.id, { state: 'OPEN', updatedAt: now(), stateReason: reopen ? 'REOPENED' : current.stateReason, labels: [...current.labels.filter(label => !isWorkflowLabel(label.name)), { id: '', name: labelName(target), color: '8d93a8' }] })
  }
  return act([issue.id], apply, async () => {
    const { labels } = await detailsOf(issue.repo)
    // An issue without a workflow label is already in Backlog, so that label is optional.
    if (!labels[target] && target !== 'backlog') throw new Error(`Falta a label ${labelName(target)} em ${issue.repo}.`)
    const current = workspace.get().base.issues[issue.id] ?? issue
    const old = current.labels.filter(label => isWorkflowLabel(label.name) && label.name !== labelName(target)).map(label => label.id).filter(Boolean)
    // One step at a time, and the new label first: GitHub does not undo a step when the next one
    // fails, and this way the issue never loses its place without getting another.
    let result = current
    if (labels[target]) {
      result = await api.addLabels(issue.id, [labels[target]])
      assertSession(started)
      // Kept even if the next step fails: the following action must know about this label.
      touched.set(issue.id, Date.now())
      commit(store(result))
    }
    if (old.length) { result = await api.removeLabels(issue.id, old); assertSession(started) }
    if (reopen) result = await api.reopenIssue(issue.id)
    return store(result)
  }, `A mudança de etapa da issue #${issue.number} não foi concluída.`)
}

export async function closeIssue(issue: Issue, reason: CloseReason) {
  const toast = notify('success', `#${issue.number} fechada${reason === 'NOT_PLANNED' ? ' como não planejada' : ''}.`, { label: 'Desfazer', run: () => void reopenIssue(issue) })
  const ok = await act([issue.id], data => patchIssue(data, issue.id, { state: 'CLOSED', stateReason: reason, updatedAt: now() }), async () => store(await api.closeIssue(issue.id, reason)), `#${issue.number} continua aberta.`)
  if (!ok) dismiss(toast)
  return ok
}
export function reopenIssue(issue: Issue) {
  return act([issue.id], data => patchIssue(data, issue.id, { state: 'OPEN', stateReason: 'REOPENED', updatedAt: now() }), async () => store(await api.reopenIssue(issue.id)), `#${issue.number} continua fechada.`)
}

/** `restore` brings back the text of an issue that was not created. */
export function createIssue(repo: Repo, title: string, body: string, restore?: () => void) {
  const id = `draft:${crypto.randomUUID()}`
  const { account } = session.get()
  const draft: Issue = { id, repo: repo.name, number: 0, title, url: `${repo.url}/issues`, state: 'OPEN', stateReason: null, createdAt: now(), updatedAt: now(), author: account && { login: account.login, avatarUrl: account.avatarUrl }, labels: [], comments: 0, pulls: [], draft: true }
  return act([id], store(draft), async () => {
    const issue = await api.createIssue(repo.id, title, body)
    touched.set(issue.id, Date.now())
    return store(issue)
  }, `A issue “${title}” não foi criada.`, restore && { label: 'Recuperar texto', run: restore })
}

export function linkPull(issueId: string, pullId: string) {
  const link: Change = data => setLink(data, issueId, pullId, true)
  // GitHub may take a moment to list the new link, so the confirmed state includes it either way.
  return act([issueId, pullId], link, async () => { const issue = await api.linkPull(issueId, pullId); return data => link(store(issue)(data)) }, 'O PR não foi vinculado.')
}
export function unlinkPull(issueId: string, pullId: string) {
  const unlink: Change = data => setLink(data, issueId, pullId, false)
  return act([issueId, pullId], unlink, async () => {
    const { issue, fromText } = await api.unlinkPull(issueId, pullId)
    if (fromText) throw new Error('O vínculo está escrito na descrição do PR (como “Closes #1”). Edite a descrição no GitHub para removê-lo.')
    return data => unlink(store(issue)(data))
  }, 'O PR continua vinculado.')
}

export async function mergePull(pull: Pull, method: MergeMethod) {
  const closedBy = (data: Data) => issuesClosedByMerge(data.pulls[pull.id] ?? pull, data.repos.find(repo => repo.name === pull.repo)?.defaultBranch)
  const merge = (mergedAt: string, issues: { id: string }[]): Change => data => issues.reduce(
    (next, { id }) => patchIssue(next, id, { state: 'CLOSED', stateReason: 'COMPLETED', updatedAt: mergedAt }),
    patchPull(data, pull.id, { state: 'MERGED', mergedAt, updatedAt: mergedAt }),
  )
  const { base, data } = workspace.get(), expected = closedBy(data)
  // Includes the issues of an unlink that GitHub may still refuse, so their actions wait for the merge.
  const affected = new Set([...expected, ...closedBy(base)].map(issue => issue.id))
  let closed: { id: string; number: number }[] = []
  const ok = await act([pull.id, ...affected], merge(now(), expected), async () => {
    // Links made just before the merge may have been refused by now.
    closed = closedBy(workspace.get().base)
    const result = await api.mergePull(pull, method)
    for (const { id } of closed) touched.set(id, Date.now())
    // GitHub closes the issues shortly after the merge; until then, keep them closed here.
    return data => merge(result.mergedAt ?? now(), closed)(storePull(result)(data))
  }, `O PR #${pull.number} não recebeu merge.`)
  if (ok) {
    notify('success', `Merge do PR #${pull.number} feito${closed.length ? `. Issues fechadas: ${closed.map(issue => `#${issue.number}`).join(', ')}` : ''}.`)
    setTimeout(() => void sync('delta'), 5_000)
  }
  return ok
}
export async function closePull(pull: Pull) {
  const toast = notify('success', `PR #${pull.number} fechado sem merge.`, { label: 'Desfazer', run: () => void reopenPull(pull) })
  const ok = await act([pull.id], data => patchPull(data, pull.id, { state: 'CLOSED', updatedAt: now() }), async () => storePull(await api.closePull(pull.id)), `O PR #${pull.number} continua aberto.`)
  if (!ok) dismiss(toast)
  return ok
}
export function reopenPull(pull: Pull) {
  return act([pull.id], data => patchPull(data, pull.id, { state: 'OPEN', updatedAt: now() }), async () => storePull(await api.reopenPull(pull.id)), `O PR #${pull.number} continua fechado.`)
}
export async function reviewPull(pull: Pull, body: string, commit: string) {
  const ok = await act([pull.id], data => data, async () => storePull(await api.addReview(pull.id, body, commit)), `A revisão do PR #${pull.number} não foi publicada.`)
  if (ok) notify('success', `Revisão publicada como comentário no PR #${pull.number}.`)
  return ok
}
export function setDraft(pull: Pull, isDraft: boolean) {
  return act([pull.id], data => patchPull(data, pull.id, { isDraft }), async () => storePull(await (isDraft ? api.markDraft : api.markReady)(pull.id)), `O PR #${pull.number} não mudou.`)
}

export async function markReadyAndMerge(pull: Pull, method: MergeMethod) {
  return await setDraft(pull, false) && mergePull({ ...pull, isDraft: false }, method)
}

export function missingLabels(data: Data, repo: string) {
  const details = data.details[repo]
  return details ? workflow.filter(status => !details.labels[status]) : []
}
export async function createLabels(repoName: string) {
  const started = epoch
  try {
    await detailsOf(repoName)
    assertSession(started)
    const { base } = workspace.get(), missing = missingLabels(base, repoName), repo = base.repos.find(item => item.name === repoName)
    if (!repo || !missing.length) return Boolean(repo)
    const created = await api.createLabels(repo.id, missing)
    if (epoch !== started) return false
    commit(data => { const details = data.details[repoName]!; return { ...data, details: { ...data.details, [repoName]: { ...details, labels: { ...details.labels, ...created } } } } })
    return true
  } catch (error) {
    if (epoch === started && !expired(error)) notify('error', `As labels não foram criadas em ${repoName}. ${(error as Error).message}`)
    return false
  }
}

// Reading from GitHub

async function loadRepos() {
  const started = epoch, repos = await api.fetchRepos()
  if (epoch === started) { commit(data => ({ ...data, repos })); workspace.set(({ ready }) => ({ ready: { ...ready, repos: true } })) }
  return repos
}

/**
 * One search covers all the repositories of the account, so choosing which ones to show needs no
 * request. Repositories of other owners are added one by one while there are few of them.
 */
export function qualifiers(login: string, repos: Pick<Repo, 'name'>[]) {
  const others = new Map<string, string[]>()
  for (const { name } of repos) {
    const owner = name.split('/')[0]!
    if (owner !== login) others.set(owner, [...others.get(owner) ?? [], name])
  }
  return [`user:${login}`, ...[...others].flatMap(([owner, names]) => names.length > 10 ? [`user:${owner}`] : names.map(name => `repo:${name}`))]
}
function chunks(parts: string[]) {
  return Array.from({ length: Math.ceil(parts.length / 20) }, (_, index) => parts.slice(index * 20, (index + 1) * 20).join(' '))
}
function wantedParts() {
  const { account } = session.get(), prefs = preferences.get(), { repos } = workspace.get().base
  const wanted = repos.filter(repo => (['board', 'issues', 'pulls'] as const).some(view => includes(scopeOf(prefs, view), repo.name)))
  return qualifiers(account!.login, wanted)
}
const matches = (parts: string[], repo: string) => parts.includes(`user:${repo.split('/')[0]}`) || parts.includes(`repo:${repo}`)

/** GitHub takes a few seconds to index a change and to close the issues of a merge. */
const settleTime = 60_000
const changedSince = (id: string, startedAt: number) => (touched.get(id) ?? 0) >= startedAt

/**
 * Stores an answer to a request made at `startedAt`, without the parts that are older than what
 * changed here since. After the settle time, GitHub is always right.
 */
function receive({ issues = [], pulls = [] }: { issues?: Issue[]; pulls?: Pull[] }, startedAt: number) {
  commit(data => {
    const current = <T extends Issue | Pull>(items: T[], known: Record<string, T>) => items.filter(item => {
      const changed = touched.get(item.id) ?? 0
      return changed < startedAt && !(startedAt - changed < settleTime && known[item.id] && known[item.id].updatedAt > item.updatedAt)
    })
    // An item also carries copies of the items linked to it, which can be old even if it is not.
    const changed = [...touched.keys()].filter(id => changedSince(id, startedAt))
    const changedPulls = changed.flatMap(id => data.pulls[id] ?? []), changedIssues = changed.flatMap(id => data.issues[id] ?? [])
    return upsert(data, {
      issues: current(issues, data.issues).map(issue => ({ ...issue, pulls: changedPulls.reduce((refs, pull) => withRef(refs, toPullRef(pull), pull.issues.some(ref => ref.id === issue.id)), issue.pulls) })),
      pulls: current(pulls, data.pulls).map(pull => ({ ...pull, issues: changedIssues.reduce((refs, issue) => withRef(refs, toIssueRef(issue), issue.pulls.some(ref => ref.id === pull.id)), pull.issues) })),
    })
  })
}

/** `isMain` marks the lists as loaded; a smaller search that ends first must not. */
async function loadParts(parts: string[], startedAt: number, started: number, isMain = false) {
  const setReady = (kind: 'issues' | 'pulls' | 'closed') => { if (isMain) workspace.set(({ ready }) => ({ ready: { ...ready, [kind]: true } })) }
  let denied = false, truncated = false
  const isLoaded = (item: Issue | Pull, texts = parts) => !item.id.startsWith('draft:') && matches(texts, item.repo)
  const isSettled = (item: Issue | Pull) => !changedSince(item.id, startedAt - settleTime)
  const open = async <T extends Issue | Pull>(kind: 'issues' | 'pulls', find: (text: string, after: string | null) => Promise<api.Page<T>>) => {
    const seen = new Set<string>()
    const results = await Promise.all(chunks(parts).map(text => api.searchAll(find, `is:open ${text}`, items => {
      assertSession(started)
      items.forEach(item => seen.add(item.id))
      receive({ [kind]: items }, startedAt)
    })))
    assertSession(started)
    denied ||= results.some(result => result.denied)
    truncated ||= results.some(result => result.truncated)
    // Whatever was open and is not in the answer was closed, moved or deleted.
    if (results.every(result => result.complete)) commit(data => remove(data, kind, Object.values<Issue | Pull>(data[kind]).filter(item => item.state === 'OPEN' && isLoaded(item) && isSettled(item) && !seen.has(item.id)).map(item => item.id)))
    setReady(kind)
  }
  await Promise.all([
    open('issues', api.searchIssues),
    open('pulls', api.searchPulls),
    Promise.all(chunks(parts).map(async text => {
      const page = await api.searchIssues(`is:closed ${text}`)
      assertSession(started)
      receive({ issues: page.items }, startedAt)
      workspace.set(({ closedCursors }) => ({ closedCursors: page.cursor && !extended.has(text) ? { ...closedCursors, [text]: page.cursor } : closedCursors }))
      if (!page.items.length && page.total) return
      const seen = new Set(page.items.map(item => item.id))
      let gone = Object.values(workspace.get().base.issues).filter(item => item.state === 'CLOSED' && isLoaded(item, text.split(' ')) && isSettled(item) && !seen.has(item.id)).map(item => item.id)
      // Older issues that the user asked for are checked one by one. The others leave, and the next page brings them again.
      if (extended.has(text)) {
        const older = gone, exists = new Set<string>()
        for (let index = 0; index < older.length; index += 100) {
          const found = await api.fetchItems(older.slice(index, index + 100))
          assertSession(started)
          receive(found, startedAt)
          for (const item of found.issues) exists.add(item.id)
        }
        gone = older.filter(id => !exists.has(id) && !changedSince(id, startedAt))
      }
      commit(data => remove(data, 'issues', gone))
    })).then(() => setReady('closed')),
  ])
  assertSession(started)
  for (const part of parts) covered.add(part)
  const warning = denied ? 'O token não permite ler tudo. Libere Issues e Pull requests para ver os vínculos completos.' : truncated ? 'Há mais de 1000 itens abertos. A lista mostra os mais recentes.' : ''
  if (warning) workspace.set({ warning })
  void loadChecks(openPulls().filter(pull => isLoaded(pull)).map(pull => pull.id), started)
}

async function loadDetails(started: number) {
  const { base } = workspace.get()
  const active = new Set([...Object.values(base.issues), ...Object.values(base.pulls)].map(item => item.repo))
  const repos = base.repos.filter(repo => active.has(repo.name)), ids = repos.map(repo => repo.id)
  assignTones(repos.map(repo => repo.name))
  if (!ids.length) return
  const details = await api.fetchDetails(ids)
  if (epoch === started) commit(data => ({ ...data, details: { ...data.details, ...details } }))
}

async function loadChecks(ids: string[], started: number, retry = true) {
  if (!ids.length) return
  try {
    const checks = await api.fetchChecks(ids)
    if (epoch !== started) return
    workspace.set(state => ({ checks: { ...state.checks, ...checks } }))
    // GitHub only starts to work out whether a PR has conflicts when someone asks.
    const unknown = ids.filter(id => checks[id]?.mergeable === 'UNKNOWN')
    if (retry && unknown.length) setTimeout(() => { if (epoch === started) void loadChecks(unknown, started, false) }, 4_000)
  } catch { /* The state of the checks is extra information; the list works without it. */ }
}
const openPulls = () => Object.values(workspace.get().base.pulls).filter(pull => pull.state === 'OPEN')

async function fullSync(started: number) {
  const startedAt = Date.now()
  covered = new Set()
  workspace.set({ warning: '' })
  const parts = wantedParts(), known = workspace.get().base.repos.length > 0
  const lists = loadParts(parts, startedAt, started, true)
  // Without a cached list of repositories, those of other owners are only known now.
  const repos = loadRepos().then(() => {
    const more = epoch === started ? wantedParts().filter(part => !parts.includes(part)) : []
    return more.length ? loadParts(more, startedAt, started) : undefined
  })
  const details = (known ? lists : Promise.all([lists, repos])).then(() => repos).then(() => epoch === started ? loadDetails(started) : undefined)
  await Promise.all([lists, repos, details])
  assertSession(started)
  // Items of repositories that were archived, deleted or taken out of the token.
  commit(data => {
    const known = new Set(data.repos.map(repo => repo.name)), lost = (item: Issue | Pull) => !known.has(item.repo)
    return remove(remove(data, 'issues', Object.values(data.issues).filter(lost).map(item => item.id)), 'pulls', Object.values(data.pulls).filter(lost).map(item => item.id))
  })
}

/** Overlaps the last sync, because the search index lags and clocks differ. */
const overlap = 5 * 60_000
async function deltaSync(started: number, since: number) {
  const startedAt = Date.now(), date = `updated:>=${new Date(since - overlap).toISOString().slice(0, 19)}Z`
  const changed: string[] = []
  await Promise.all(chunks([...covered]).flatMap(text => [
    api.searchAll(api.searchIssues, `${date} ${text}`, issues => { assertSession(started); receive({ issues }, startedAt) }),
    api.searchAll(api.searchPulls, `${date} ${text}`, pulls => { assertSession(started); changed.push(...pulls.map(pull => pull.id)); receive({ pulls }, startedAt) }),
  ]))
  if (epoch !== started) return
  const { checks } = workspace.get()
  void loadChecks(openPulls().filter(pull => changed.includes(pull.id) || !checks[pull.id] || ['PENDING', 'EXPECTED'].includes(checks[pull.id]!.ci ?? '')).map(pull => pull.id), started)
}

const pollEvery = 60_000, fullEvery = 15 * 60_000
let lastFull = 0
let running: { kind: 'full' | 'delta'; work: Promise<void> } | null = null

export function sync(kind: 'full' | 'delta'): Promise<void> {
  if (!session.get().account) return Promise.resolve()
  // What the search for changes cannot see, such as deleted items, waits for a full one.
  if (running) return kind === 'full' && running.kind === 'delta' ? running.work.then(() => sync('full')) : running.work
  const started = epoch, startedAt = Date.now(), { syncedAt } = workspace.get()
  const full = kind === 'full' || syncedAt === null || !covered.size || startedAt - lastFull > fullEvery
  workspace.set({ syncing: full ? 'full' : 'delta' })
  const work = (full ? fullSync(started) : deltaSync(started, syncedAt)).then(
    () => { if (epoch === started) { if (full) lastFull = startedAt; workspace.set({ syncedAt: startedAt, error: '' }) } },
    error => { if (epoch === started && !expired(error)) workspace.set({ error: (error as Error).message }) },
  ).finally(() => { if (running?.work === work) running = null; if (epoch === started) workspace.set({ syncing: null }) })
  running = { kind: full ? 'full' : 'delta', work }
  return work
}

/** Loads repositories of other owners when they are switched on. */
async function cover() {
  const started = epoch
  if (!covered.size || !session.get().account) return
  const more = wantedParts().filter(part => !covered.has(part))
  if (!more.length) return
  for (const part of more) covered.add(part)
  try { await loadParts(more, Date.now(), started) }
  catch (error) { if (epoch === started) { for (const part of more) covered.delete(part); if (!expired(error)) workspace.set({ error: (error as Error).message }) } }
}

export async function loadMoreClosed() {
  const { closedCursors, loadingClosed } = workspace.get(), started = epoch
  if (loadingClosed) return
  workspace.set({ loadingClosed: true })
  try {
    await Promise.all(Object.entries(closedCursors).map(async ([text, after]) => {
      extended.add(text)
      const startedAt = Date.now(), page = await api.searchIssues(`is:closed ${text}`, after)
      if (epoch !== started) return
      receive({ issues: page.items }, startedAt)
      workspace.set(({ closedCursors: { [text]: _, ...others } }) => ({ closedCursors: page.cursor ? { ...others, [text]: page.cursor } : others }))
    }))
  } catch (error) { if (epoch === started && !expired(error)) notify('error', `As issues antigas não foram carregadas. ${(error as Error).message}`) }
  finally { if (epoch === started) workspace.set({ loadingClosed: false }) }
}

// Lifecycle

export function resetWorkspace() {
  epoch++
  running = null
  lastFull = 0
  covered = new Set()
  extended.clear()
  touched.clear()
  queues.clear()
  // They may name private issues, and their buttons act on the account that is leaving.
  toasts.set({ items: [] })
  workspace.set(initial)
}

/** Shows the cached copy, then keeps it up to date while the page is visible. */
export function startWorkspace(accountId: number) {
  resetWorkspace()
  const started = epoch
  let saving: ReturnType<typeof setTimeout> | undefined, saved = emptyData
  const stopSaving = workspace.subscribe(() => {
    const { base } = workspace.get()
    if (base === saved || !mayStoreData()) return
    clearTimeout(saving)
    saving = setTimeout(() => { if (epoch === started && mayStoreData()) { saved = base; void writeSnapshot(accountId, base) } }, 1_000)
  })
  const stopCovering = preferences.subscribe(() => void cover())
  void (async () => {
    const snapshot = session.get().remembered ? await readSnapshot(accountId) : undefined
    if (epoch !== started) return
    if (snapshot) { saved = snapshot.data; workspace.set({ base: snapshot.data, data: snapshot.data, ready: { repos: true, issues: true, pulls: true, closed: true } }) }
    await sync('full')
  })()
  const poll = () => { if (document.visibilityState === 'visible' && Date.now() - (workspace.get().syncedAt ?? 0) >= pollEvery - 1_000) void sync('delta') }
  const timer = setInterval(poll, pollEvery)
  document.addEventListener('visibilitychange', poll)
  return () => { clearInterval(timer); clearTimeout(saving); document.removeEventListener('visibilitychange', poll); stopSaving(); stopCovering(); resetWorkspace() }
}

