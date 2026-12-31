import { Badge, DropdownMenu, IconButton, Tooltip } from '@radix-ui/themes'
import { CheckCircledIcon, CrossCircledIcon, DotsHorizontalIcon, ExternalLinkIcon, Link2Icon, LinkBreak2Icon, UpdateIcon } from '@radix-ui/react-icons'
import { columns, isWorkflowLabel, resolveStatus, titles } from '../domain/kanban'
import type { Checks, Issue, Label, Pull, PullRef } from '../domain/model'
import { useStore } from '../store/createStore'
import { preferences, repoColor } from '../store/preferences'
import { closeIssue, closePull, reopenIssue, setDraft, unlinkPull, workspace } from '../store/workspace'
import { shortName } from './format'
import { PullIcon } from './icons'
import { touch, useMedia } from './media'
import { openDialog, openMerge, requestMove } from './state'

export function RepoName({ repo }: { repo: string }) {
  const color = useStore(preferences, state => repoColor(state, repo))
  return <span className="repo-name" title={repo}><span className="repo-dot" style={{ background: color }} /><span>{shortName(repo)}</span></span>
}

export function Labels({ labels }: { labels: Label[] }) {
  const shown = labels.filter(label => !isWorkflowLabel(label.name))
  return shown.map(label => <span key={label.id || label.name} className="label" style={{ '--label': `#${label.color}` } as React.CSSProperties}>{label.name}</span>)
}

/** A mouse reads the title of a linked item by resting on it; a finger needs it on the screen. */
export const LinkedTitle = ({ children }: { children: string }) => <span className="touch-only linked-title">{children}</span>

export function LinkedPull({ pull }: { pull: PullRef }) {
  return <a className="linked" href={pull.url} target="_blank" rel="noopener noreferrer" title={pull.title}><PullIcon state={pull.state} isDraft={pull.isDraft} />#{pull.number}<LinkedTitle>{pull.title}</LinkedTitle></a>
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

function MenuButton({ label }: { label: string }) {
  return <DropdownMenu.Trigger><IconButton size="1" variant="ghost" color="gray" aria-label={label}><DotsHorizontalIcon /></IconButton></DropdownMenu.Trigger>
}
const External = ({ url }: { url: string }) => <DropdownMenu.Item asChild><a href={url} target="_blank" rel="noopener noreferrer">Abrir no GitHub<ExternalLinkIcon className="menu-end" /></a></DropdownMenu.Item>

/** A submenu needs room beside the menu and a steady pointer, so touch screens list the columns in place. */
function MoveItems({ issue }: { issue: Issue }) {
  const flat = useMedia(touch), status = resolveStatus(issue)
  const items = columns.filter(column => column !== status).map(column => <DropdownMenu.Item key={column} onSelect={() => requestMove(issue, column)}>{titles[column]}</DropdownMenu.Item>)
  if (flat) return <DropdownMenu.Group aria-label="Mover para"><DropdownMenu.Label>Mover para</DropdownMenu.Label>{items}<DropdownMenu.Separator /></DropdownMenu.Group>
  return <DropdownMenu.Sub><DropdownMenu.SubTrigger>Mover para</DropdownMenu.SubTrigger><DropdownMenu.SubContent>{items}</DropdownMenu.SubContent></DropdownMenu.Sub>
}

export function IssueMenu({ issue }: { issue: Issue }) {
  const pulls = useStore(workspace, state => state.data.pulls)
  const open = issue.pulls.filter(pull => pull.state === 'OPEN')
  return (
    <DropdownMenu.Root>
      <MenuButton label={`Ações da issue #${issue.number}`} />
      <DropdownMenu.Content align="end" size="1">
        <MoveItems issue={issue} />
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
