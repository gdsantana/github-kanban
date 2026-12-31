export interface Actor { login: string; avatarUrl: string }
export interface Label { id: string; name: string; color: string }
export type IssueState = 'OPEN' | 'CLOSED'
export type PullState = 'OPEN' | 'CLOSED' | 'MERGED'
export type CloseReason = 'COMPLETED' | 'NOT_PLANNED'
export type MergeMethod = 'SQUASH' | 'MERGE' | 'REBASE'

export interface IssueRef { id: string; repo: string; number: number; title: string; url: string; state: IssueState }
export interface PullRef { id: string; repo: string; number: number; title: string; url: string; state: PullState; isDraft: boolean; mergedAt: string | null }

export interface Issue extends IssueRef {
  stateReason: string | null
  createdAt: string
  updatedAt: string
  author: Actor | null
  labels: Label[]
  comments: number
  pulls: PullRef[]
  /** Created here and not confirmed by GitHub yet. */
  draft?: boolean
}

export interface Pull extends PullRef {
  createdAt: string
  updatedAt: string
  author: Actor | null
  labels: Label[]
  comments: number
  base: string
  head: string
  headOid: string
  additions: number
  deletions: number
  review: 'APPROVED' | 'CHANGES_REQUESTED' | 'REVIEW_REQUIRED' | null
  issues: IssueRef[]
}

export interface Repo { id: string; name: string; url: string; isPrivate: boolean; defaultBranch: string; hasIssues: boolean; canPush: boolean }

export type WorkflowLabel = 'backlog' | 'ready' | 'in-progress'
export interface RepoDetails { methods: MergeMethod[]; defaultMethod: MergeMethod; labels: Partial<Record<WorkflowLabel, string>> }

export interface Checks {
  /** The commit that these results are about. */
  head: string
  mergeable: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN'
  mergeState: string
  ci: 'SUCCESS' | 'FAILURE' | 'ERROR' | 'PENDING' | 'EXPECTED' | null
}
