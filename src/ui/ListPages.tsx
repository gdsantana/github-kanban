import { useMemo, useState } from 'react'
import { Badge, Button, Heading, IconButton, SegmentedControl, Skeleton, TextField, Tooltip } from '@radix-ui/themes'
import { ChatBubbleIcon, CheckIcon, LayersIcon, MagnifyingGlassIcon, ResetIcon } from '@radix-ui/react-icons'
import { resolveStatus, titles } from '../domain/kanban'
import type { Issue, Pull } from '../domain/model'
import { useStore } from '../store/createStore'
import { includes, preferences, scopeOf, type View } from '../store/preferences'
import { closeIssue, loadMoreClosed, reopenIssue, workspace } from '../store/workspace'
import { byUpdate, matchesText, plural, timeAgo } from './format'
import { IssueIcon, PullIcon } from './icons'
import { ChecksBadge, IssueMenu, Labels, LinkedPull, LinkedTitle, PullMenu, RepoName, useChecks } from './items'
import { compact, phone, useMedia } from './media'
import { ProjectList, ProjectsButton } from './ProjectList'
import { openMerge, ui, useUI, type IssueFilter } from './state'

export function useVisible<T extends Issue | Pull>(view: View, items: Record<string, T>) {
  const repos = useStore(workspace, state => state.data.repos), scope = useStore(preferences, state => scopeOf(state, view))
  return useMemo(() => {
    const known = new Set(repos.map(repo => repo.name))
    return Object.values(items).filter(item => (!known.size || known.has(item.repo)) && includes(scope, item.repo)).sort(byUpdate)
  }, [items, repos, scope])
}

function ListPage<T extends Issue | Pull>({ view, title, filters, items, loading, empty, row, footer }: { view: View; title: string; filters?: React.ReactNode; items: T[]; loading: boolean; empty: string; row: (item: T) => React.ReactNode; footer?: React.ReactNode }) {
  const [text, setText] = useState(''), grouped = useUI(state => state.grouped), isCompact = useMedia(compact)
  const shown = useMemo(() => text.trim() ? items.filter(item => matchesText(text.trim(), item)) : items, [items, text])
  const groups = useMemo(() => {
    const result = new Map<string, T[]>()
    for (const item of shown) { const key = grouped ? item.repo : ''; const list = result.get(key); if (list) list.push(item); else result.set(key, [item]) }
    return [...result]
  }, [shown, grouped])
  return (
    <div className="page list-page">
      <aside aria-label="Projetos"><div className="section-bar"><Heading as="h2" size="3">Projetos</Heading></div><ProjectList view={view} /></aside>
      <div className="list-main">
        <div className="section-bar">
          <Heading as="h1" size="4">{title} <span className="muted" aria-live="polite">{loading && !items.length ? '' : shown.length}</span></Heading>
          <div className="filters">
            {filters}
            {isCompact ? <Tooltip content="Agrupar por projeto"><IconButton className="group-button" variant="soft" color={grouped ? undefined : 'gray'} aria-label="Agrupar por projeto" aria-pressed={grouped} onClick={() => ui.set({ grouped: !grouped })}><LayersIcon /></IconButton></Tooltip>
              : <SegmentedControl.Root size="1" value={grouped ? 'repo' : 'recent'} onValueChange={value => ui.set({ grouped: value === 'repo' })} aria-label="Ordem"><SegmentedControl.Item value="recent">Recentes</SegmentedControl.Item><SegmentedControl.Item value="repo">Por projeto</SegmentedControl.Item></SegmentedControl.Root>}
            <TextField.Root className="search" value={text} onChange={event => setText(event.target.value)} placeholder="Filtrar" aria-label={`Filtrar ${title.toLowerCase()}`} data-search><TextField.Slot><MagnifyingGlassIcon /></TextField.Slot></TextField.Root>
            <ProjectsButton view={view} className="narrow-only" />
          </div>
        </div>
        {loading && !items.length ? <div className="rows loading" aria-label="Carregando">{[0, 1, 2, 3, 4, 5].map(key => <Skeleton key={key} height="54px" />)}</div>
          : !shown.length ? <p className="list-empty">{text ? 'Nada encontrado com esse filtro.' : empty}</p>
            : groups.map(([repo, list]) => <section key={repo} aria-label={repo || title}>{repo && <h2 className="group-title"><RepoName repo={repo} /><span className="muted">{list.length}</span></h2>}<ul className="rows">{list.map(row)}</ul></section>)}
        {footer}
      </div>
    </div>
  )
}

export function IssueRow({ issue }: { issue: Issue }) {
  const status = resolveStatus(issue)
  return (
    <li className="row" data-draft={issue.draft}>
      <IssueIcon state={issue.state} reason={issue.stateReason} />
      <div className="row-main">
        <div className="row-title">{issue.draft ? <span>{issue.title}</span> : <a href={issue.url} target="_blank" rel="noopener noreferrer">{issue.title}</a>}<Labels labels={issue.labels} /></div>
        <div className="row-meta"><RepoName repo={issue.repo} />{issue.draft ? <span>Criando…</span> : <><span>#{issue.number}</span><span>{issue.author?.login ?? 'ghost'}</span><time dateTime={issue.updatedAt} title={new Date(issue.updatedAt).toLocaleString()}>{timeAgo(issue.updatedAt)}</time></>}{issue.comments > 0 && <span className="comments"><ChatBubbleIcon />{issue.comments}<span className="sr-only"> comentários</span></span>}</div>
      </div>
      {!issue.draft && <div className="row-end">
        <div className="row-tags">
          {issue.pulls.map(pull => <LinkedPull key={pull.id} pull={pull} />)}
          {status !== 'exception' && status !== 'backlog' && <Badge color={status === 'done' ? 'violet' : status === 'in-review' ? 'green' : status === 'ready' ? 'sky' : 'amber'}>{titles[status]}</Badge>}
        </div>
        <div className="row-actions">
          {issue.state === 'OPEN' ? <Tooltip content="Fechar como concluída"><IconButton size="1" variant="soft" color="gray" aria-label={`Fechar issue #${issue.number}`} onClick={() => void closeIssue(issue, 'COMPLETED')}><CheckIcon /></IconButton></Tooltip> : <Tooltip content="Reabrir"><IconButton size="1" variant="soft" color="gray" aria-label={`Reabrir issue #${issue.number}`} onClick={() => void reopenIssue(issue)}><ResetIcon /></IconButton></Tooltip>}
          <IssueMenu issue={issue} />
        </div>
      </div>}
    </li>
  )
}

const emptyIssues: Record<IssueFilter, string> = { open: 'Nenhuma issue aberta nos projetos escolhidos.', closed: 'Nenhuma issue fechada nos projetos escolhidos.', unlinked: 'Toda issue fechada tem um PR com merge.' }

export function IssuesPage() {
  const issues = useVisible('issues', useStore(workspace, state => state.data.issues)), ready = useStore(workspace, state => state.ready), filter = useUI(state => state.issueFilter)
  const hasMore = useStore(workspace, state => Object.keys(state.closedCursors).length > 0), loadingClosed = useStore(workspace, state => state.loadingClosed)
  const items = useMemo(() => issues.filter(issue => filter === 'open' ? issue.state === 'OPEN' : filter === 'closed' ? issue.state === 'CLOSED' : resolveStatus(issue) === 'exception'), [issues, filter])
  return <ListPage view="issues" title="Issues" items={items} loading={!(filter === 'open' ? ready.issues : ready.closed)} empty={emptyIssues[filter]} row={issue => <IssueRow key={issue.id} issue={issue} />}
    filters={<SegmentedControl.Root size="1" value={filter} onValueChange={value => ui.set({ issueFilter: value as IssueFilter })} aria-label="Estado"><SegmentedControl.Item value="open">Abertas</SegmentedControl.Item><SegmentedControl.Item value="closed">Fechadas</SegmentedControl.Item><SegmentedControl.Item value="unlinked">Sem merge</SegmentedControl.Item></SegmentedControl.Root>}
    footer={filter !== 'open' && hasMore ? <div className="list-more"><Button variant="soft" color="gray" loading={loadingClosed} onClick={() => void loadMoreClosed()}>Buscar mais antigas</Button></div> : undefined} />
}

const reviews = { APPROVED: ['green', 'Aprovado'], CHANGES_REQUESTED: ['red', 'Mudanças pedidas'], REVIEW_REQUIRED: ['amber', 'Falta revisão'] } as const

export function PullRow({ pull }: { pull: Pull }) {
  const checks = useChecks(pull)
  const review = pull.review && reviews[pull.review]
  return (
    <li className="row">
      <PullIcon state={pull.state} isDraft={pull.isDraft} />
      <div className="row-main">
        <div className="row-title"><a href={pull.url} target="_blank" rel="noopener noreferrer">{pull.title}</a><Labels labels={pull.labels} /></div>
        <div className="row-meta"><RepoName repo={pull.repo} /><span>#{pull.number}</span><span>{pull.author?.login ?? 'ghost'}</span><time dateTime={pull.updatedAt} title={new Date(pull.updatedAt).toLocaleString()}>{timeAgo(pull.updatedAt)}</time><span className="branch" title={`${pull.head} em ${pull.base}`}>{pull.head}<span className="touch-only"> em {pull.base}</span></span><span className="diff"><ins>+{pull.additions}</ins> <del>−{pull.deletions}</del></span></div>
      </div>
      <div className="row-end">
        <div className="row-tags">
          {pull.issues.map(issue => <a key={issue.id} className="linked" href={issue.url} target="_blank" rel="noopener noreferrer" title={issue.title}><IssueIcon state={issue.state} />#{issue.number}<LinkedTitle>{issue.title}</LinkedTitle></a>)}
          {pull.isDraft && <Badge color="gray">Rascunho</Badge>}
          {review && <Badge color={review[0]}>{review[1]}</Badge>}
          <ChecksBadge checks={checks} />
        </div>
        <div className="row-actions">
          <Button size="1" variant="soft" disabled={checks?.mergeable === 'CONFLICTING'} aria-label={`Fazer merge do PR #${pull.number}`} onClick={() => openMerge(pull.id)}>Merge</Button>
          <PullMenu pull={pull} />
        </div>
      </div>
    </li>
  )
}

export function PullsPage() {
  const pulls = useVisible('pulls', useStore(workspace, state => state.data.pulls)), ready = useStore(workspace, state => state.ready.pulls)
  const items = useMemo(() => pulls.filter(pull => pull.state === 'OPEN'), [pulls])
  const conflicts = useStore(workspace, state => state.checks), blocked = items.filter(pull => conflicts[pull.id]?.head === pull.headOid && conflicts[pull.id]?.mergeable === 'CONFLICTING').length
  return <ListPage view="pulls" title={useMedia(phone) ? 'PRs' : 'Pull requests'} items={items} loading={!ready} empty="Nenhum PR aberto nos projetos escolhidos." row={pull => <PullRow key={pull.id} pull={pull} />} filters={blocked > 0 ? <Badge color="red">{plural(blocked, 'com conflito', 'com conflitos')}</Badge> : undefined} />
}
