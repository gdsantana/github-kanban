import { describe, it, expect } from 'vitest'
import { resolveStatus, workflowLabels, transitionError, type Issue } from './kanban'
const issue = (overrides: Partial<Issue> = {}): Issue => ({ id: 'a/b#1', repo: 'a/b', number: 1, title: 'Teste', url: 'https://github.com/a/b/issues/1', state: 'OPEN', labels: ['bug'], prs: [], ...overrides })
const merged = { number: 2, url: 'https://github.com/a/b/pull/2', state: 'MERGED', mergedAt: '2026-01-01', isDraft: false }
describe('estado real do GitHub', () => {
  it('usa Backlog sem workflow e preserva labels comuns', () => { expect(resolveStatus(issue())).toBe('backlog'); expect(workflowLabels(['bug', 'status:ready', 'priority:high'], 'in-progress')).toEqual(['bug', 'priority:high', 'status:in-progress']) })
  it('prioriza labels conflitantes de forma determinística', () => expect(resolveStatus(issue({ labels: ['status:ready', 'status:in-progress'] }))).toBe('in-progress'))
  it('deriva Review de PR aberto inclusive draft', () => expect(resolveStatus(issue({ prs: [{ ...merged, state: 'OPEN', mergedAt: null, isDraft: true }] }))).toBe('in-review'))
  it('exige issue fechada e merge para Done', () => { expect(resolveStatus(issue({ state: 'CLOSED', prs: [merged] }))).toBe('done'); expect(resolveStatus(issue({ state: 'CLOSED' }))).toBe('exception'); expect(resolveStatus(issue({ prs: [merged] }))).toBe('backlog') })
  it('bloqueia movimentos falsos e saída de Review', () => { expect(transitionError(issue(), 'done')).toBeTruthy(); expect(transitionError(issue(), 'in-review')).toBeTruthy(); expect(transitionError(issue({ prs: [{ ...merged, state: 'OPEN', mergedAt: null }] }), 'ready')).toBeTruthy(); expect(transitionError(issue({ prs: [merged] }), 'ready')).toBeNull() })
  it('não infere vínculos de menções no título', () => expect(resolveStatus(issue({ title: 'Mencionado em PR #2' }))).toBe('backlog'))
})
