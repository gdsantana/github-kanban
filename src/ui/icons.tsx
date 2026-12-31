import type { PullState } from '../domain/model'

/* Issue and PR states, which Radix Icons does not have, on the same 15px grid. */
const Icon = ({ children }: { children: React.ReactNode }) => (
  <svg width="15" height="15" viewBox="0 0 15 15" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
)
const branch = <><circle cx="3.75" cy="3.5" r="1.6" /><circle cx="3.75" cy="11.5" r="1.6" /><path d="M3.75 5.1v4.8" /></>

const openIssue = <><circle cx="7.5" cy="7.5" r="5.6" /><circle cx="7.5" cy="7.5" r="1" fill="currentColor" /></>
const openPull = <><circle cx="11.25" cy="11.5" r="1.6" /><path d="M11.25 9.9V5.2c0-1-.7-1.7-1.7-1.7H7.4M8.9 1.9 7.3 3.5l1.6 1.6" /></>

/* For the navigation, where the name is next to them. */
export const IssuesGlyph = () => <Icon>{openIssue}</Icon>
export const PullsGlyph = () => <Icon>{branch}{openPull}</Icon>

export function IssueIcon({ state, reason }: { state: 'OPEN' | 'CLOSED'; reason?: string | null }) {
  if (state === 'OPEN') return <span className="state" data-state="open"><Icon>{openIssue}</Icon><span className="sr-only">Aberta</span></span>
  const skipped = reason === 'NOT_PLANNED' || reason === 'DUPLICATE'
  return <span className="state" data-state={skipped ? 'draft' : 'merged'}><Icon><circle cx="7.5" cy="7.5" r="5.6" />{skipped ? <path d="M4 11 11 4" /> : <path d="m5.2 7.7 1.6 1.6 3-3.3" />}</Icon><span className="sr-only">{skipped ? 'Fechada, não planejada' : 'Fechada'}</span></span>
}

export function PullIcon({ state, isDraft }: { state: PullState; isDraft: boolean }) {
  const [kind, text, art] = state === 'MERGED' ? ['merged', 'Com merge', <><circle cx="11.25" cy="8" r="1.6" /><path d="M3.75 5.1c.3 2 2.6 2.9 5.9 2.9" /></>] as const
    : state === 'CLOSED' ? ['closed', 'Fechado', <><circle cx="11.25" cy="11.5" r="1.6" /><path d="M11.25 9.9V7.6M9.8 2.2l2.9 2.9M12.7 2.2 9.8 5.1" /></>] as const
      : isDraft ? ['draft', 'Rascunho', <><circle cx="11.25" cy="11.5" r="1.6" /><path d="M11.25 3.4v.1M11.25 6.9v.1" /></>] as const
        : ['open', 'Aberto', openPull] as const
  return <span className="state" data-state={kind}><Icon>{branch}{art}</Icon><span className="sr-only">{text}</span></span>
}

export const BrandMark = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path fill="var(--p-accent)" d="M1 1h4v14H1z" /><path fill="var(--p-violet)" d="M6 1h4v9H6z" /><path fill="var(--p-secondary)" d="M11 1h4v5h-4z" /></svg>
)
