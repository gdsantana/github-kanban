export const columns = ['backlog', 'ready', 'in-progress', 'in-review', 'done'] as const
export type Status = typeof columns[number]
export const titles: Record<Status, string> = { backlog: 'Backlog', ready: 'Ready', 'in-progress': 'In Progress', 'in-review': 'In Review', done: 'Done' }
export interface PullRequest { number: number; url: string; state: string; mergedAt: string | null; isDraft: boolean }
export interface Issue { id: string; repo: string; number: number; title: string; url: string; state: 'OPEN' | 'CLOSED'; labels: string[]; prs: PullRequest[] }
export const workflow = ['status:backlog', 'status:ready', 'status:in-progress']
export function resolveStatus(issue: Issue): Status | 'exception' {
  if (issue.state === 'CLOSED') return issue.prs.some(pr => pr.mergedAt !== null) ? 'done' : 'exception'
  if (issue.prs.some(pr => pr.state === 'OPEN')) return 'in-review'
  if (issue.labels.includes('status:in-progress')) return 'in-progress'
  if (issue.labels.includes('status:ready')) return 'ready'
  return 'backlog'
}
export function workflowLabels(labels: string[], target: Status) { return [...labels.filter(label => !workflow.includes(label)), `status:${target}`] }
export function transitionError(issue: Issue, target: Status): string | null {
  if (target === 'done') return 'Done exige uma issue fechada e um PR vinculado mergeado. Faça o merge no GitHub e sincronize.'
  if (target === 'in-review') return 'In Review é definido por um PR aberto vinculado. Abra e vincule o PR no GitHub.'
  if (issue.prs.some(pr => pr.state === 'OPEN')) return 'Feche ou desvincule o PR aberto no GitHub antes de mover esta issue.'
  return null
}
