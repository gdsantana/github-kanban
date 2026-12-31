import { memo, useMemo, useState } from 'react'
import { DndContext, DragOverlay, MouseSensor, TouchSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core'
import { Badge, Button, Heading, Select, Skeleton, TextField, Tooltip } from '@radix-ui/themes'
import { MagnifyingGlassIcon } from '@radix-ui/react-icons'
import { columns, isWorkflowLabel, planMove, resolveStatus, titles, type Status } from '../domain/kanban'
import type { Issue } from '../domain/model'
import { useStore } from '../store/createStore'
import { includes, preferences, repoColor } from '../store/preferences'
import { loadMoreClosed, workspace } from '../store/workspace'
import { byUpdate, matchesText, plural } from './format'
import { IssueMenu, Labels, LinkedPull, RepoName, RunLink } from './items'
import { ProjectsButton } from './ProjectList'
import { openDialog, requestMove } from './state'

const help: Record<Status, string> = { backlog: 'Issues abertas sem etapa definida.', ready: 'Prontas para começar.', 'in-progress': 'Em andamento.', 'in-review': 'Issues com um PR aberto vinculado.', done: 'Issues fechadas com o merge de um PR.' }
const empty: Record<Status, string> = { backlog: 'Nada no backlog', ready: 'Arraste para cá o que vem a seguir', 'in-progress': 'Nada em andamento', 'in-review': 'Solte uma issue aqui para vincular um PR', done: 'Nada concluído ainda' }
const pageSize = 30

export const IssueCard = memo(function IssueCard({ issue, overlay }: { issue: Issue; overlay?: boolean }) {
  const color = useStore(preferences, state => repoColor(state, issue.repo))
  const conflicting = issue.labels.filter(label => isWorkflowLabel(label.name)).length > 1
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: overlay ? `overlay:${issue.id}` : issue.id, data: { issue }, disabled: overlay || issue.draft })
  return (
    <article ref={setNodeRef} {...listeners} className="card" data-dragging={isDragging || undefined} data-overlay={overlay} data-draft={issue.draft} style={{ '--repo': color } as React.CSSProperties}>
      <div className="card-top"><RepoName repo={issue.repo} />{issue.draft ? <span className="muted">Criando…</span> : <><span className="muted">#{issue.number}</span><IssueMenu issue={issue} /></>}</div>
      <h3>{issue.draft ? issue.title : <a href={issue.url} target="_blank" rel="noopener noreferrer" draggable={false}>{issue.title}</a>}</h3>
      {(conflicting || issue.pulls.length > 0 || issue.labels.some(label => !isWorkflowLabel(label.name))) && <div className="tags">{conflicting && <Tooltip content="A issue tem mais de uma label de status. Mova-a para deixar só uma."><Badge size="1" color="amber" tabIndex={0}>Labels conflitantes</Badge></Tooltip>}{issue.pulls.map(pull => <LinkedPull key={pull.id} pull={pull} />)}<Labels labels={issue.labels} /></div>}
      <RunLink kind="develop" item={issue} />
    </article>
  )
})

/** Says before the drop what it will do. */
function dropHint(issue: Issue | null, status: Status) {
  if (!issue) return null
  const move = planMove(issue, status)
  if (move.kind === 'link') return 'Vincular um PR'
  if (move.kind === 'merge') return `Merge do #${move.pull.number}`
  if (move.kind === 'reopen') return 'Reabrir'
  return move.kind === 'blocked' ? 'Não disponível' : null
}

function Column({ status, issues, dragged, loading }: { status: Status; issues: Issue[]; dragged: Issue | null; loading: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: status }), [limit, setLimit] = useState(pageSize)
  const hasMore = useStore(workspace, state => Object.keys(state.closedCursors).length > 0), loadingClosed = useStore(workspace, state => state.loadingClosed)
  const hint = dropHint(dragged, status), blocked = dragged !== null && planMove(dragged, status).kind === 'blocked'
  const older = status === 'done' && hasMore && issues.length <= limit
  return (
    <section ref={setNodeRef} className="column" aria-label={titles[status]} data-over={isOver && !blocked || undefined} data-blocked={blocked || undefined}>
      <header><Tooltip content={help[status]}><h2 data-status={status}>{titles[status]}</h2></Tooltip>{hint ? <span className="hint">{hint}</span> : <Badge color="gray">{issues.length}{status === 'done' && hasMore ? '+' : ''}</Badge>}</header>
      <div className="cards">
        {issues.slice(0, limit).map(issue => <IssueCard key={issue.id} issue={issue} />)}
        {loading && !issues.length && [0, 1].map(key => <Skeleton key={key} height="92px" />)}
        {!loading && !issues.length && <p className="column-empty">{empty[status]}</p>}
        {issues.length > limit && <Button variant="soft" color="gray" onClick={() => setLimit(limit + pageSize)}>Mostrar mais {Math.min(pageSize, issues.length - limit)}</Button>}
        {older && <Button variant="soft" color="gray" loading={loadingClosed} onClick={() => { setLimit(limit + pageSize); void loadMoreClosed() }}>Buscar mais antigas</Button>}
      </div>
    </section>
  )
}

export function BoardPage() {
  const issues = useStore(workspace, state => state.data.issues), repos = useStore(workspace, state => state.data.repos), ready = useStore(workspace, state => state.ready)
  const scope = useStore(preferences, state => state.board), boardRepo = useStore(preferences, state => state.boardRepo)
  const [text, setText] = useState(''), [dragged, setDragged] = useState<Issue | null>(null)
  const known = useMemo(() => new Set(repos.map(repo => repo.name)), [repos])
  const included = useMemo(() => Object.values(issues).filter(issue => (!known.size || known.has(issue.repo)) && includes(scope, issue.repo)), [issues, known, scope])
  // The saved project stays chosen while it loads or when it has no issues.
  const filter = boardRepo !== 'all' && includes(scope, boardRepo) && (!known.size || known.has(boardRepo)) ? boardRepo : 'all'
  const options = useMemo(() => [...new Set([...included.map(issue => issue.repo), ...filter === 'all' ? [] : [filter]])].sort((a, b) => a.localeCompare(b)), [included, filter])
  const groups = useMemo(() => {
    const result: Record<Status | 'exception', Issue[]> = { backlog: [], ready: [], 'in-progress': [], 'in-review': [], done: [], exception: [] }
    for (const issue of included) if ((filter === 'all' || issue.repo === filter) && (!text.trim() || matchesText(text.trim(), issue))) result[resolveStatus(issue)].push(issue)
    for (const list of Object.values(result)) list.sort(byUpdate)
    return result
  }, [included, filter, text])
  // A touch has to rest on the card first, so that the finger can still scroll the column.
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }))
  return (
    <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={({ active }) => setDragged(active.data.current!.issue as Issue)} onDragCancel={() => setDragged(null)} onDragEnd={({ over }) => { setDragged(null); if (over && dragged) requestMove(issues[dragged.id] ?? dragged, over.id as Status) }}>
      <div className="page board-page">
        <div className="section-bar">
          <Heading as="h1" size="4">Quadro</Heading>
          <div className="filters">
            {groups.exception.length > 0 && <Button variant="ghost" color="amber" onClick={() => openDialog({ type: 'unlinked', issueIds: groups.exception.map(issue => issue.id) })}>{plural(groups.exception.length, 'fechada sem merge', 'fechadas sem merge')}</Button>}
            <TextField.Root className="search" value={text} onChange={event => setText(event.target.value)} placeholder="Filtrar" aria-label="Filtrar issues do quadro" data-search><TextField.Slot><MagnifyingGlassIcon /></TextField.Slot></TextField.Root>
            <Select.Root value={filter} onValueChange={value => preferences.set({ boardRepo: value })}><Select.Trigger variant="soft" color="gray" aria-label="Projeto exibido" className="repo-select" /><Select.Content position="popper"><Select.Item value="all">Todos os projetos</Select.Item>{options.map(repo => <Select.Item key={repo} value={repo}>{repo}</Select.Item>)}</Select.Content></Select.Root>
            <ProjectsButton view="board" />
          </div>
        </div>
        <div className="board">{columns.map(status => <Column key={status} status={status} issues={groups[status]} dragged={dragged} loading={!(status === 'done' ? ready.closed : ready.issues)} />)}</div>
      </div>
      <DragOverlay dropAnimation={null}>{dragged && <IssueCard issue={dragged} overlay />}</DragOverlay>
    </DndContext>
  )
}
