import { Badge, DropdownMenu, IconButton, Tooltip } from '@radix-ui/themes'
import { CheckCircledIcon, CrossCircledIcon, DotsHorizontalIcon, ExternalLinkIcon, Link2Icon, LinkBreak2Icon, UpdateIcon } from '@radix-ui/react-icons'
import { agentLink } from '../agents/links'
import { agentNames, type Run, type RunKind, type RunState } from '../agents/protocol'
import { columns, isWorkflowLabel, resolveStatus, titles } from '../domain/kanban'
import type { Checks, Issue, Label, Pull, PullRef } from '../domain/model'
import { findRun, agents } from '../store/agents'
import { useStore } from '../store/createStore'
import { preferences, repoColor } from '../store/preferences'
import { closeIssue, closePull, reopenIssue, setDraft, unlinkPull, workspace } from '../store/workspace'
import { shortName } from './format'
import { PullIcon } from './icons'
import { openDialog, openMerge, requestMove } from './state'

export function RepoName({ repo }: { repo: string }) {
  const color = useStore(preferences, state => repoColor(state, repo))
  return <span className="repo-name" title={repo}><span className="repo-dot" style={{ background: color }} />{shortName(repo)}</span>
}

export function Labels({ labels }: { labels: Label[] }) {
  const shown = labels.filter(label => !isWorkflowLabel(label.name))
  return shown.map(label => <span key={label.id || label.name} className="label" style={{ '--label': `#${label.color}` } as React.CSSProperties}>{label.name}</span>)
}

export function LinkedPull({ pull }: { pull: PullRef }) {
  return <a className="linked" href={pull.url} target="_blank" rel="noopener noreferrer" title={pull.title}><PullIcon state={pull.state} isDraft={pull.isDraft} />#{pull.number}</a>
}

/** The checks of a PR, once they are about its last commit. */
export const useChecks = (pull: Pull) => useStore(workspace, state => state.checks[pull.id]?.head === pull.headOid ? state.checks[pull.id] : undefined)

export function ChecksBadge({ checks }: { checks: Checks | undefined }) {
  if (!checks) return null
  if (checks.mergeable === 'CONFLICTING') return <Badge color="red"><CrossCircledIcon />Conflito</Badge>
  if (checks.ci === 'FAILURE' || checks.ci === 'ERROR') return <Badge color="red"><CrossCircledIcon />CI falhou</Badge>
  if (checks.ci === 'PENDING' || checks.ci === 'EXPECTED') return <Badge color="amber"><UpdateIcon />CI rodando</Badge>
  if (checks.ci === 'SUCCESS') return <Badge color="green"><CheckCircledIcon />CI passou</Badge>
  return null
}

const runStates: Record<RunState, [color: 'gray' | 'amber' | 'green' | 'red' | 'sky', text: string]> = { starting: ['gray', 'Iniciando'], working: ['sky', 'Trabalhando'], blocked: ['amber', 'Precisa de você'], idle: ['green', 'Terminou o turno'], error: ['red', 'Erro'], ended: ['gray', 'Encerrado'], failed: ['red', 'Falhou'] }
export function RunBadge({ run }: { run: Run }) {
  const [color, text] = runStates[run.state]
  return <Badge color={color}>{text}</Badge>
}

/** Shows the agent of an issue or PR where the item is listed, and opens its terminal. */
export function RunLink({ kind, item }: { kind: RunKind; item: { repo: string; number: number } }) {
  const run = useStore(agents, state => findRun(state.runs, kind, item.repo, item.number))
  if (!run) return null
  return <button className="run-link" aria-label={`Agente em #${item.number}: ${runStates[run.state][1]}`} onClick={() => openDialog({ type: 'agent-output', runId: run.id })}><RunBadge run={run} /></button>
}

/** Opens the agent of the computer in use through its own link, which works from any site and without the bridge. */
export function AgentLink({ kind, item, ...props }: { kind: RunKind; item: { repo: string; number: number } } & React.ComponentProps<'a'>) {
  const links = useStore(preferences, state => state.links)
  return <a {...props} href={agentLink(links, kind, item.repo, item.number)}>Abrir no {agentNames[links.agent]}</a>
}

function MenuButton({ label }: { label: string }) {
  return <DropdownMenu.Trigger><IconButton size="1" variant="ghost" color="gray" aria-label={label}><DotsHorizontalIcon /></IconButton></DropdownMenu.Trigger>
}
const External = ({ url }: { url: string }) => <DropdownMenu.Item asChild><a href={url} target="_blank" rel="noopener noreferrer">Abrir no GitHub<ExternalLinkIcon className="menu-end" /></a></DropdownMenu.Item>

export function IssueMenu({ issue }: { issue: Issue }) {
  const pulls = useStore(workspace, state => state.data.pulls)
  const status = resolveStatus(issue), open = issue.pulls.filter(pull => pull.state === 'OPEN')
  return (
    <DropdownMenu.Root>
      <MenuButton label={`Ações da issue #${issue.number}`} />
      <DropdownMenu.Content align="end" size="1">
        <DropdownMenu.Sub>
          <DropdownMenu.SubTrigger>Mover para</DropdownMenu.SubTrigger>
          <DropdownMenu.SubContent>{columns.filter(column => column !== status).map(column => <DropdownMenu.Item key={column} onSelect={() => requestMove(issue, column)}>{titles[column]}</DropdownMenu.Item>)}</DropdownMenu.SubContent>
        </DropdownMenu.Sub>
        {issue.state === 'OPEN' && <DropdownMenu.Item onSelect={() => openDialog({ type: 'start-agent', kind: 'develop', itemId: issue.id })}>Desenvolver com agente…</DropdownMenu.Item>}
        {issue.state === 'OPEN' && <DropdownMenu.Item asChild><AgentLink kind="develop" item={issue} /></DropdownMenu.Item>}
        {issue.state === 'OPEN' && <DropdownMenu.Item onSelect={() => openDialog({ type: 'link-issue', issueId: issue.id })}>Vincular PR…</DropdownMenu.Item>}
        {open.filter(pull => pulls[pull.id]).map(pull => <DropdownMenu.Item key={pull.id} onSelect={() => openMerge(pull.id)}>Fazer merge do #{pull.number}…</DropdownMenu.Item>)}
        <DropdownMenu.Separator />
        {issue.state === 'OPEN' ? <>
          <DropdownMenu.Item onSelect={() => void closeIssue(issue, 'COMPLETED')}>Fechar como concluída</DropdownMenu.Item>
          <DropdownMenu.Item onSelect={() => void closeIssue(issue, 'NOT_PLANNED')}>Fechar como não planejada</DropdownMenu.Item>
        </> : <DropdownMenu.Item onSelect={() => void reopenIssue(issue)}>Reabrir</DropdownMenu.Item>}
        <DropdownMenu.Separator />
        <External url={issue.url} />
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  )
}

export function PullMenu({ pull }: { pull: Pull }) {
  return (
    <DropdownMenu.Root>
      <MenuButton label={`Ações do PR #${pull.number}`} />
      <DropdownMenu.Content align="end" size="1">
        <DropdownMenu.Item onSelect={() => openDialog({ type: 'start-agent', kind: 'review', itemId: pull.id })}>Revisar com agente…</DropdownMenu.Item>
        <DropdownMenu.Item asChild><AgentLink kind="review" item={pull} /></DropdownMenu.Item>
        <DropdownMenu.Item onSelect={() => openDialog({ type: 'link-pull', pullId: pull.id })}>Vincular issue…</DropdownMenu.Item>
        <DropdownMenu.Item onSelect={() => void setDraft(pull, !pull.isDraft)}>{pull.isDraft ? 'Marcar como pronto para revisão' : 'Converter em rascunho'}</DropdownMenu.Item>
        <DropdownMenu.Separator />
        <DropdownMenu.Item color="red" onSelect={() => void closePull(pull)}>Fechar sem merge</DropdownMenu.Item>
        <DropdownMenu.Separator />
        <External url={pull.url} />
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  )
}

export function LinkToggle({ linked, issueId, pullId, onLink, label }: { linked: boolean; issueId: string; pullId: string; onLink: () => void; label: string }) {
  return (
    <Tooltip content={linked ? 'Desvincular' : 'Vincular'}>
      <IconButton size="1" variant={linked ? 'solid' : 'soft'} aria-pressed={linked} aria-label={`${linked ? 'Desvincular' : 'Vincular'} ${label}`} onClick={() => linked ? void unlinkPull(issueId, pullId) : onLink()}>{linked ? <LinkBreak2Icon /> : <Link2Icon />}</IconButton>
    </Tooltip>
  )
}
