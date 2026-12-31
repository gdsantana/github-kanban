import { describe, expect, it } from 'vitest'
import { issue, pull } from '../test/fixtures'
import { issuesClosedByMerge, planMove, resolveStatus } from './kanban'

const open = pull(), merged = pull({ id: 'PR_2', number: 2, state: 'MERGED', mergedAt: '2026-01-01T00:00:00Z' })
const labels = (...names: string[]) => names.map(name => ({ id: name, name, color: 'ffffff' }))

describe('coluna da issue', () => {
  it('usa Backlog quando não há label de workflow', () => expect(resolveStatus(issue({ labels: labels('bug') }))).toBe('backlog'))
  it('resolve labels conflitantes de forma determinística', () => expect(resolveStatus(issue({ labels: labels('status:ready', 'status:in-progress') }))).toBe('in-progress'))
  it('deriva In Review de um PR aberto, inclusive rascunho', () => expect(resolveStatus(issue({ pulls: [pull({ isDraft: true })] }))).toBe('in-review'))
  it('exige issue fechada e merge para Done', () => {
    expect(resolveStatus(issue({ state: 'CLOSED', pulls: [merged] }))).toBe('done')
    expect(resolveStatus(issue({ state: 'CLOSED' }))).toBe('exception')
    expect(resolveStatus(issue({ pulls: [merged] }))).toBe('backlog')
  })
})

describe('o que cada movimento pede ao GitHub', () => {
  it('troca labels entre as etapas de trabalho', () => expect(planMove(issue(), 'ready')).toEqual({ kind: 'labels', target: 'ready' }))
  it('não faz nada na mesma coluna', () => expect(planMove(issue(), 'backlog').kind).toBe('none'))
  it('pede um PR para In Review e um merge para Done', () => {
    expect(planMove(issue(), 'in-review').kind).toBe('link')
    expect(planMove(issue({ pulls: [open] }), 'done')).toMatchObject({ kind: 'merge', pull: { id: open.id } })
  })
  it('explica por que um movimento não é possível', () => {
    expect(planMove(issue(), 'done').kind).toBe('blocked')
    expect(planMove(issue({ pulls: [open] }), 'ready').kind).toBe('blocked')
    expect(planMove(issue({ pulls: [open, pull({ id: 'PR_3', number: 3 })] }), 'done').kind).toBe('blocked')
  })
  it('um PR aberto manda na coluna também de uma issue fechada', () => expect(planMove(issue({ state: 'CLOSED', pulls: [merged, open] }), 'ready').kind).toBe('blocked'))
  it('confirma a reabertura ao sair de Done', () => expect(planMove(issue({ state: 'CLOSED', pulls: [merged] }), 'ready')).toEqual({ kind: 'reopen', target: 'ready' }))
})

it('só fecha issues em merge para a branch padrão', () => {
  const linked = pull({ issues: [issue()] })
  expect(issuesClosedByMerge(linked, 'main')).toHaveLength(1)
  expect(issuesClosedByMerge({ ...linked, base: 'develop' }, 'main')).toEqual([])
})
