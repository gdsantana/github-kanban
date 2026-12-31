import { useMemo, useState } from 'react'
import { Button, Heading, Skeleton } from '@radix-ui/themes'
import { pullTurn, resolveStatus, titles, type PullTurn, type Status } from '../domain/kanban'
import type { Issue, Pull } from '../domain/model'
import { useStore } from '../store/createStore'
import { preferences, repoColor } from '../store/preferences'
import { workspace } from '../store/workspace'
import { plural, shortName } from './format'
import { IssueRow, PullRow, useVisible } from './ListPages'
import { ui, useUI } from './state'

const turns: [PullTurn, string][] = [['blocked', 'Precisam de atenção'], ['ready', 'Prontos para merge'], ['waiting', 'Aguardando']]
const stages: Status[] = ['in-review', 'in-progress', 'ready', 'backlog']
const pageSize = 5

function Group<T extends { id: string }>({ title, items, row }: { title: string; items: T[]; row: (item: T) => React.ReactNode }) {
  const [limit, setLimit] = useState(pageSize)
  if (!items.length) return null
  return (
    <section aria-label={title}>
      <h3 className="group-title">{title}<span className="muted">{items.length}</span></h3>
      <ul className="rows">{items.slice(0, limit).map(row)}</ul>
      {items.length > limit && <div className="list-more"><Button variant="soft" color="gray" onClick={() => setLimit(limit + 20)}>Mostrar mais {Math.min(20, items.length - limit)}</Button></div>}
    </section>
  )
}

function ProjectButton({ repo, name, issues, pulls, active }: { repo: string; name: string; issues: number; pulls: number; active: boolean }) {
  const color = useStore(preferences, state => repo === 'all' ? 'var(--p-muted)' : repoColor(state, repo))
  return (
    <button type="button" className="project-card" aria-pressed={active} style={{ '--repo': color } as React.CSSProperties} onClick={() => ui.set({ summaryRepo: active ? 'all' : repo })}>
      <span className="project-card-name">{name}</span>
      <span className="muted">{plural(issues, 'issue', 'issues')}, {plural(pulls, 'PR', 'PRs')}</span>
    </button>
  )
}

/** Projects, pull requests and cards on one screen, for phones and tablets. What needs someone comes first. */
export function SummaryPage() {
  const ready = useStore(workspace, state => state.ready), checks = useStore(workspace, state => state.checks), chosen = useUI(state => state.summaryRepo)
  const allIssues = useVisible('board', useStore(workspace, state => state.data.issues)), allPulls = useVisible('pulls', useStore(workspace, state => state.data.pulls))
  const issues = useMemo(() => allIssues.filter(issue => issue.state === 'OPEN'), [allIssues]), pulls = useMemo(() => allPulls.filter(pull => pull.state === 'OPEN'), [allPulls])
  const projects = useMemo(() => {
    const counts = new Map<string, { repo: string; issues: number; pulls: number }>()
    const count = (repo: string, kind: 'issues' | 'pulls') => { const entry = counts.get(repo) ?? { repo, issues: 0, pulls: 0 }; entry[kind]++; counts.set(repo, entry) }
    for (const issue of issues) count(issue.repo, 'issues')
    for (const pull of pulls) count(pull.repo, 'pulls')
    return [...counts.values()].sort((a, b) => b.pulls - a.pulls || b.issues - a.issues || a.repo.localeCompare(b.repo))
  }, [issues, pulls])
  const filter = projects.some(({ repo }) => repo === chosen) ? chosen : 'all', isShown = ({ repo }: Issue | Pull) => filter === 'all' || repo === filter
  const shownPulls = pulls.filter(isShown), shownIssues = issues.filter(isShown)
  // With the owner where two projects would look the same.
  const nameOf = (name: string) => projects.some(({ repo }) => repo !== name && shortName(repo) === shortName(name)) ? name : shortName(name)
  const turnOf = (pull: Pull) => pullTurn(pull, checks[pull.id]?.head === pull.headOid ? checks[pull.id] : undefined)
  const loading = <div className="rows loading" aria-label="Carregando">{[0, 1, 2].map(key => <Skeleton key={key} height="72px" />)}</div>
  return (
    <div className="page summary-page">
      <Heading as="h1" size="4" className="sr-only">Resumo</Heading>
      <div className="project-cards" role="group" aria-label="Filtrar por projeto">
        <ProjectButton repo="all" name="Todos os projetos" issues={issues.length} pulls={pulls.length} active={filter === 'all'} />
        {projects.map(project => <ProjectButton key={project.repo} {...project} name={nameOf(project.repo)} active={filter === project.repo} />)}
      </div>
      <div className="summary-columns">
        <section className="summary-column" aria-labelledby="summary-pulls">
          <div className="section-bar"><Heading as="h2" size="4" id="summary-pulls">Pull requests <span className="muted">{ready.pulls ? shownPulls.length : ''}</span></Heading><a className="see-all" href="#/pulls">Ver lista</a></div>
          {!ready.pulls && !shownPulls.length ? loading : !shownPulls.length ? <p className="list-empty">Nenhum PR aberto.</p>
            : turns.map(([turn, title]) => <Group key={`${filter} ${turn}`} title={title} items={shownPulls.filter(pull => turnOf(pull) === turn)} row={pull => <PullRow key={pull.id} pull={pull} />} />)}
        </section>
        <section className="summary-column" aria-labelledby="summary-cards">
          <div className="section-bar"><Heading as="h2" size="4" id="summary-cards">Cards <span className="muted">{ready.issues ? shownIssues.length : ''}</span></Heading><a className="see-all" href="#/kanban">Ver quadro</a></div>
          {!ready.issues && !shownIssues.length ? loading : !shownIssues.length ? <p className="list-empty">Nenhuma issue aberta.</p>
            : stages.map(stage => <Group key={`${filter} ${stage}`} title={titles[stage]} items={shownIssues.filter(issue => resolveStatus(issue) === stage)} row={issue => <IssueRow key={issue.id} issue={issue} />} />)}
        </section>
      </div>
    </div>
  )
}
