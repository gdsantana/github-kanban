import type { RunKind } from '../agents/protocol'
import type { WorkflowLabel } from '../domain/model'
import { missingLabels, moveIssue, workspace } from '../store/workspace'
import { planMove, type Status } from '../domain/kanban'
import type { Issue } from '../domain/model'
import { createStore, useStore } from '../store/createStore'
import { notify } from '../store/toasts'

export type Dialog =
  /** `head` is the commit under review: later ones need a new confirmation. */
  | { type: 'merge'; pullId: string; head: string }
  | { type: 'link-issue'; issueId: string }
  | { type: 'link-pull'; pullId: string }
  | { type: 'reopen'; issueId: string; target: WorkflowLabel }
  | { type: 'labels'; issueId: string; target: WorkflowLabel }
  | { type: 'new-issue'; draft?: { repoId: string; title: string; body: string } }
  | { type: 'unlinked'; issueIds: string[] }
  | { type: 'start-agent'; kind: RunKind; itemId: string }
  | { type: 'agent-output'; runId: string }

export type IssueFilter = 'open' | 'closed' | 'unlinked'
export const ui = createStore<{ dialog: Dialog | null; route: string; issueFilter: IssueFilter; grouped: boolean }>({ dialog: null, route: location.hash.slice(1) || '/', issueFilter: 'open', grouped: false })
window.addEventListener('hashchange', () => ui.set({ route: location.hash.slice(1) || '/' }))

export const openDialog = (dialog: Dialog) => ui.set({ dialog })
export const closeDialog = () => ui.set({ dialog: null })
export function openMerge(pullId: string) {
  const pull = workspace.get().data.pulls[pullId]
  if (pull) openDialog({ type: 'merge', pullId, head: pull.headOid })
}
export const useUI = <S,>(selector: (state: ReturnType<typeof ui.get>) => S) => useStore(ui, selector)

/** Moves the issue, or opens what GitHub needs before the issue can be in that column. */
export function requestMove(issue: Issue, target: Status) {
  const move = planMove(issue, target)
  switch (move.kind) {
    case 'none': return
    case 'blocked': return notify('error', move.reason)
    case 'link': return openDialog({ type: 'link-issue', issueId: issue.id })
    case 'merge':
      if (workspace.get().data.pulls[move.pull.id]) return openMerge(move.pull.id)
      return notify('error', `O PR #${move.pull.number} é de um repositório que não está carregado. Faça o merge no GitHub.`)
    case 'reopen': return openDialog({ type: 'reopen', issueId: issue.id, target: move.target })
    case 'labels':
      if (move.target !== 'backlog' && missingLabels(workspace.get().data, issue.repo).includes(move.target)) return openDialog({ type: 'labels', issueId: issue.id, target: move.target })
      return void moveIssue(issue, move.target)
  }
}
