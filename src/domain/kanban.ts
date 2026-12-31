import type { Checks, Issue, Pull, PullRef, WorkflowLabel } from './model'

export const columns = ['backlog', 'ready', 'in-progress', 'in-review', 'done'] as const
export type Status = typeof columns[number]
export const titles: Record<Status, string> = { backlog: 'Backlog', ready: 'Ready', 'in-progress': 'In Progress', 'in-review': 'In Review', done: 'Done' }
export const workflow: WorkflowLabel[] = ['backlog', 'ready', 'in-progress']
export const labelName = (status: WorkflowLabel) => `status:${status}`
export const isWorkflowLabel = (name: string) => workflow.some(status => labelName(status) === name)

type StatusSource = Pick<Issue, 'state'> & { labels: { name: string }[]; pulls: Pick<PullRef, 'state' | 'mergedAt'>[] }

export function resolveStatus(issue: StatusSource): Status | 'exception' {
  if (issue.state === 'CLOSED') return issue.pulls.some(pull => pull.mergedAt !== null) ? 'done' : 'exception'
  if (issue.pulls.some(pull => pull.state === 'OPEN')) return 'in-review'
  const has = (status: WorkflowLabel) => issue.labels.some(label => label.name === labelName(status))
  return has('in-progress') ? 'in-progress' : has('ready') ? 'ready' : 'backlog'
}

/** What has to happen on GitHub for the issue to be in the target column. */
export type Move =
  | { kind: 'none' }
  | { kind: 'labels'; target: WorkflowLabel }
  | { kind: 'reopen'; target: WorkflowLabel }
  | { kind: 'link' }
  | { kind: 'merge'; pull: PullRef }
  | { kind: 'blocked'; reason: string }

export function planMove(issue: Issue, target: Status): Move {
  if (resolveStatus(issue) === target) return { kind: 'none' }
  const open = issue.pulls.filter(pull => pull.state === 'OPEN')
  if (target === 'done') {
    if (issue.state === 'CLOSED') return { kind: 'blocked', reason: 'Done exige um PR vinculado com merge. Esta issue foi fechada sem isso.' }
    if (open.length === 1) return { kind: 'merge', pull: open[0]! }
    return { kind: 'blocked', reason: open.length ? `Há ${open.length} PRs abertos vinculados. Escolha qual mergear no menu do card.` : 'Done exige um PR vinculado com merge. Vincule um PR primeiro ou feche a issue pelo menu.' }
  }
  if (target === 'in-review') return issue.state === 'CLOSED' ? { kind: 'blocked', reason: open.length ? `Reabra a issue pelo menu: o PR #${open[0]!.number} aberto a leva para In Review.` : 'Reabra a issue antes de vincular um PR para revisão.' } : { kind: 'link' }
  // An open PR decides the column, also of an issue that is reopened.
  if (open.length) return { kind: 'blocked', reason: `O PR #${open[0]!.number} aberto leva esta issue para In Review. Desvincule ou feche o PR para movê-la.` }
  if (issue.state === 'CLOSED') return { kind: 'reopen', target }
  return { kind: 'labels', target }
}

/** GitHub closes linked issues only for merges into the default branch. */
export function issuesClosedByMerge(pull: Pull, defaultBranch: string | undefined) {
  return pull.base === defaultBranch ? pull.issues.filter(issue => issue.state === 'OPEN') : []
}

export type PullTurn = 'blocked' | 'ready' | 'waiting'

export function pullTurn(pull: Pick<Pull, 'isDraft' | 'review'>, checks: Checks | undefined): PullTurn {
  // The author is still working on a draft.
  if (pull.isDraft) return 'waiting'
  if (pull.review === 'CHANGES_REQUESTED') return 'blocked'
  if (!checks) return 'waiting'
  const { mergeable, ci, mergeState } = checks
  if (mergeable === 'CONFLICTING' || ci === 'FAILURE' || ci === 'ERROR') return 'blocked'
  if (mergeable !== 'MERGEABLE' || (ci !== 'SUCCESS' && ci !== null)) return 'waiting'
  if (pull.review !== 'APPROVED' && pull.review !== null) return 'waiting'
  // GitHub can refuse a merge even without conflicts, or not know yet: only the states it accepts count.
  return ['CLEAN', 'UNSTABLE', 'HAS_HOOKS'].includes(mergeState) ? 'ready' : 'waiting'
}
