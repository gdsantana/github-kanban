import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { DndContext, DragOverlay, MouseSensor, TouchSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core'
import { Badge, Button, Heading, Select, Skeleton, TextField, Tooltip } from '@radix-ui/themes'
import { MagnifyingGlassIcon } from '@radix-ui/react-icons'
import { columns, isWorkflowLabel, planMove, resolveStatus, titles, type Status } from '../domain/kanban'
import type { Issue } from '../domain/model'
import { useStore } from '../store/createStore'
import { includes, preferences, repoColor } from '../store/preferences'
import { loadMoreClosed, workspace } from '../store/workspace'
import { byUpdate, matchesText, plural } from './format'
import { IssueMenu, Labels, LinkedPull, RepoName } from './items'
import { phone, useMedia } from './media'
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
      {(conflicting || issue.pulls.length > 0 || issue.labels.some(label => !isWorkflowLabel(label.name))) && <div className="tags">{conflicting && <Tooltip content="A issue tem mais de uma label de status. Mova-a para deixar só uma."><Badge size="1" color="amber" tabIndex={0}>Labels conflitantes<span className="touch-only">: mova para deixar só uma</span></Badge></Tooltip>}{issue.pulls.map(pull => <LinkedPull key={pull.id} pull={pull} />)}<Labels labels={issue.labels} /></div>}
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

/** The stages with their counts: takes the board to a column, and receives cards for the ones that are off the screen. */
function StageButton({ status, count, dragged, visible, current, onShow }: { status: Status; count: string; dragged: Issue | null; visible: boolean; current: boolean; onShow: () => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: `stage:${status}`, data: { status } })
  const blocked = dragged !== null && planMove(dragged, status).kind === 'blocked'
  return <button ref={setNodeRef} type="button" className="stage" data-status={status} data-visible={visible || undefined} aria-current={current || undefined} data-over={isOver && !blocked || undefined} data-blocked={blocked || undefined} data-hint={isOver && dropHint(dragged, status) || undefined} onClick={onShow}><span className="stage-count">{count}</span><span className="stage-name">{titles[status]}</span></button>
}

function Column({ status, issues, dragged, loading, children }: { status: Status; issues: Issue[]; dragged: Issue | null; loading: boolean; children?: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: status, data: { status } }), [limit, setLimit] = useState(pageSize)
  const hasMore = useStore(workspace, state => Object.keys(state.closedCursors).length > 0), loadingClosed = useStore(workspace, state => state.loadingClosed)
  const hint = dropHint(dragged, status), blocked = dragged !== null && planMove(dragged, status).kind === 'blocked'
  const older = status === 'done' && hasMore && issues.length <= limit
  return (
    <section ref={setNodeRef} className="column" data-column={status} aria-label={titles[status]} data-over={isOver && !blocked || undefined} data-blocked={blocked || undefined}>
      <header><Tooltip content={help[status]}><h2 data-status={status}>{titles[status]}</h2></Tooltip>{hint ? <span className="hint">{hint}</span> : <Badge color="gray">{issues.length}{status === 'done' && hasMore ? '+' : ''}</Badge>}</header>
      <div className="cards">
        <p className="touch-only column-help">{help[status]}</p>
        {children}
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
  const isPhone = useMedia(phone), board = useRef<HTMLDivElement>(null), [visible, setVisible] = useState<Status[]>([])
  const hasMore = useStore(workspace, state => Object.keys(state.closedCursors).length > 0)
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
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const seen = new Set<Status>()
    const observer = new IntersectionObserver(entries => {
      for (const { target, intersectionRatio } of entries) { const status = (target as HTMLElement).dataset.column as Status; if (intersectionRatio >= 0.6) seen.add(status); else seen.delete(status) }
      setVisible([...seen])
    }, { root: board.current, threshold: 0.6 })
    for (const column of board.current!.children) observer.observe(column)
    return () => observer.disconnect()
  }, [])
  function show(status: Status) {
    const column = board.current?.querySelector<HTMLElement>(`[data-column='${status}']`)
    if (column) board.current!.scrollTo({ left: column.offsetLeft - board.current!.offsetLeft, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
  const unlinked = groups.exception.length > 0 && <Button variant="ghost" color="amber" className="unlinked" onClick={() => openDialog({ type: 'unlinked', issueIds: groups.exception.map(issue => issue.id) })}>{plural(groups.exception.length, 'fechada sem merge', 'fechadas sem merge')}</Button>
  // A touch has to rest on the card first, so that the finger can still scroll the column.
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }))
  return (
    <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={({ active }) => setDragged(active.data.current!.issue as Issue)} onDragCancel={() => setDragged(null)} onDragEnd={({ over }) => { setDragged(null); if (over && dragged) requestMove(issues[dragged.id] ?? dragged, over.data.current!.status as Status) }}>
      <div className="page board-page">
        <div className="section-bar">
          <Heading as="h1" size="4">Quadro</Heading>
          <div className="filters">
            {!isPhone && unlinked}
            <TextField.Root className="search" value={text} onChange={event => setText(event.target.value)} placeholder="Filtrar" aria-label="Filtrar issues do quadro" data-search><TextField.Slot><MagnifyingGlassIcon /></TextField.Slot></TextField.Root>
            <Select.Root value={filter} onValueChange={value => preferences.set({ boardRepo: value })}><Select.Trigger variant="soft" color="gray" aria-label="Projeto exibido" className="repo-select" /><Select.Content position="popper"><Select.Item value="all">Todos os projetos</Select.Item>{options.map(repo => <Select.Item key={repo} value={repo}>{repo}</Select.Item>)}</Select.Content></Select.Root>
            <ProjectsButton view="board" />
          </div>
        </div>
        <nav className="stages" aria-label="Etapas">{columns.map(status => <StageButton key={status} status={status} count={`${groups[status].length}${status === 'done' && hasMore ? '+' : ''}`} dragged={dragged} visible={visible.includes(status)} current={visible.length === 1 && visible[0] === status} onShow={() => show(status)} />)}</nav>
        <div ref={board} className="board" data-moving={dragged !== null || undefined}>{columns.map(status => <Column key={status} status={status} issues={groups[status]} dragged={dragged} loading={!(status === 'done' ? ready.closed : ready.issues)}>{status === 'done' && isPhone && unlinked}</Column>)}</div>
      </div>
      <DragOverlay dropAnimation={null}>{dragged && <IssueCard issue={dragged} overlay />}</DragOverlay>
    </DndContext>
  )
}
