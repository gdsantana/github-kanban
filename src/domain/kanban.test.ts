import { describe, expect, it } from 'vitest'
import { issue, pull } from '../test/fixtures'
import { issuesClosedByMerge, planMove, pullTurn, resolveStatus } from './kanban'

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

describe('situação do PR aberto', () => {
  const checks = { head: open.headOid, mergeable: 'MERGEABLE', ci: 'SUCCESS', mergeState: 'CLEAN' } as const
  const conflict = { ...checks, mergeable: 'CONFLICTING' } as const
  const approved = pull({ review: 'APPROVED' })

  it('aguarda o autor do rascunho mesmo com conflito', () => expect(pullTurn(pull({ isDraft: true }), conflict)).toBe('waiting'))
  it('bloqueia por conflito', () => expect(pullTurn(open, conflict)).toBe('blocked'))
  it.each(['FAILURE', 'ERROR'] as const)('bloqueia por CI em %s mesmo com aprovação', ci => {
    expect(pullTurn(approved, { ...checks, ci })).toBe('blocked')
  })
  it('bloqueia por alterações solicitadas mesmo sem checks', () => {
    const changes = pull({ review: 'CHANGES_REQUESTED' })
    expect(pullTurn(changes, checks)).toBe('blocked')
    expect(pullTurn(changes, undefined)).toBe('blocked')
  })
  it('aguarda os checks ou a decisão sobre conflitos mesmo com aprovação', () => {
    expect(pullTurn(approved, undefined)).toBe('waiting')
    expect(pullTurn(approved, { ...checks, mergeable: 'UNKNOWN' })).toBe('waiting')
  })
  it.each(['PENDING', 'EXPECTED'] as const)('aguarda o CI em %s', ci => expect(pullTurn(open, { ...checks, ci })).toBe('waiting'))
  it('aguarda a revisão obrigatória', () => expect(pullTurn(pull({ review: 'REVIEW_REQUIRED' }), checks)).toBe('waiting'))
  it.each(['BLOCKED', 'BEHIND', 'DIRTY', 'DRAFT', 'UNKNOWN'])('aguarda quando o GitHub não aceita o merge em %s', mergeState => {
    expect(pullTurn(approved, { ...checks, mergeState })).toBe('waiting')
  })
  it.each(['CLEAN', 'UNSTABLE', 'HAS_HOOKS'])('considera pronto o PR aprovado com CI verde em %s', mergeState => {
    expect(pullTurn(approved, { ...checks, mergeState })).toBe('ready')
  })
  it('aceita um PR sem CI nem revisão', () => expect(pullTurn(open, { ...checks, ci: null })).toBe('ready'))
})
