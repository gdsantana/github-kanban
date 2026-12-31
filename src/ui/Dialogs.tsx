import { useState } from 'react'
import { Button, Callout, Dialog, Flex, SegmentedControl, Select, Text, TextArea, TextField } from '@radix-ui/themes'
import { ExclamationTriangleIcon, MagnifyingGlassIcon } from '@radix-ui/react-icons'
import { issuesClosedByMerge, labelName, titles, workflow, resolveStatus } from '../domain/kanban'
import type { Issue, MergeMethod, Pull, WorkflowLabel } from '../domain/model'
import { useStore } from '../store/createStore'
import { includes, preferences } from '../store/preferences'
import { createIssue, createLabels, linkPull, markReadyAndMerge, mergePull, missingLabels, moveIssue, reopenIssue, workspace } from '../store/workspace'
import { byUpdate, matchesText } from './format'
import { IssueIcon, PullIcon } from './icons'
import { ChecksBadge, LinkedPull, LinkToggle, RepoName, useChecks } from './items'
import { focusWithoutKeyboard, phone, touch, useMedia } from './media'
import { closeDialog, openDialog, openMerge, ui, useUI, type Dialog as DialogState } from './state'

const methodNames: Record<MergeMethod, string> = { SQUASH: 'Squash', MERGE: 'Merge commit', REBASE: 'Rebase' }
const methodHelp: Record<MergeMethod, string> = { SQUASH: 'Junta os commits da branch em um só.', MERGE: 'Mantém os commits e cria um commit de merge.', REBASE: 'Aplica os commits um a um, sem commit de merge.' }

function Actions({ children }: { children: React.ReactNode }) {
  return <Flex gap="3" mt="5" justify="end" className="actions"><Dialog.Close><Button variant="soft" color="gray">Cancelar</Button></Dialog.Close>{children}</Flex>
}
function Warning({ color = 'amber', children }: { color?: 'amber' | 'red'; children: React.ReactNode }) {
  return <Callout.Root size="1" color={color} mt="4"><Callout.Icon><ExclamationTriangleIcon /></Callout.Icon><Callout.Text>{children}</Callout.Text></Callout.Root>
}

function MergeDialog({ pull, head }: { pull: Pull; head: string }) {
  const { details, repos } = useStore(workspace, state => state.data)
  const checks = useChecks(pull), changed = pull.headOid !== head
  const repo = repos.find(item => item.name === pull.repo), settings = details[pull.repo]
  const methods = settings?.methods.length ? settings.methods : (['SQUASH', 'MERGE', 'REBASE'] as MergeMethod[])
  const [chosen, setMethod] = useState<MergeMethod | null>(null)
  const method = chosen ?? settings?.defaultMethod ?? methods[0]!
  const closes = issuesClosedByMerge(pull, repo?.defaultBranch)
  const conflict = checks?.mergeable === 'CONFLICTING', failed = checks?.ci === 'FAILURE' || checks?.ci === 'ERROR'
  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (changed) return openMerge(pull.id)
    closeDialog()
    void (pull.isDraft ? markReadyAndMerge(pull, method) : mergePull(pull, method))
  }
  return (
    <form onSubmit={submit}>
      <Dialog.Title>Merge do PR #{pull.number}</Dialog.Title>
      <Dialog.Description size="2">{pull.title}</Dialog.Description>
      <Flex align="center" gap="2" mt="3" wrap="wrap"><RepoName repo={pull.repo} /><Text size="1" color="gray" className="refs"><code>{pull.head}</code> em <code>{pull.base}</code></Text><ChecksBadge checks={checks} /></Flex>
      <Flex direction="column" gap="2" mt="4">
        <SegmentedControl.Root className="methods" value={method} onValueChange={value => setMethod(value as MergeMethod)} aria-label="Método de merge">{methods.map(item => <SegmentedControl.Item key={item} value={item}>{methodNames[item]}</SegmentedControl.Item>)}</SegmentedControl.Root>
        <Text size="1" color="gray">{methodHelp[method]}</Text>
      </Flex>
      {closes.length > 0 && <Text as="p" size="2" mt="4">Também fecha {closes.map(issue => `#${issue.number} ${issue.title}`).join(', ')}.</Text>}
      {pull.issues.length > 0 && !closes.length && repo && pull.base !== repo.defaultBranch && <Text as="p" size="2" mt="4" color="gray">As issues vinculadas continuam abertas: o GitHub só as fecha em merges para {repo.defaultBranch}.</Text>}
      {pull.isDraft && <Warning>Este PR é um rascunho. Ele será marcado como pronto antes do merge.</Warning>}
      {changed && <Warning>A branch {pull.head} recebeu novos commits enquanto esta janela estava aberta. Confira-os antes de continuar.</Warning>}
      {conflict ? <Warning color="red">A branch tem conflitos com {pull.base}. Resolva-os antes do merge.</Warning> : failed ? <Warning color="red">Os checks do CI falharam. O merge pode quebrar {pull.base}.</Warning> : null}
      <Actions><Button type="submit" disabled={conflict}>{changed ? 'Já conferi os commits' : pull.isDraft ? 'Marcar como pronto e fazer merge' : 'Fazer merge'}</Button></Actions>
    </form>
  )
}

function LinkDialog({ issue, pull }: { issue?: Issue; pull?: Pull }) {
  const data = useStore(workspace, state => state.data), [text, setText] = useState('')
  const repo = (issue ?? pull)!.repo
  const linked = new Set((issue?.pulls ?? pull!.issues).map(ref => ref.id))
  const items = Object.values<Issue | Pull>(issue ? data.pulls : data.issues).filter(item => item.repo === repo && !(item as Issue).draft && (item.state === 'OPEN' || linked.has(item.id)) && (!text.trim() || matchesText(text.trim(), item))).sort((a, b) => Number(linked.has(b.id)) - Number(linked.has(a.id)) || byUpdate(a, b))
  return <>
    <Dialog.Title>{issue ? `Vincular um PR à issue #${issue.number}` : `Vincular uma issue ao PR #${pull!.number}`}</Dialog.Title>
    <Dialog.Description size="2" color="gray">{issue ? issue.title : pull!.title}. O merge do PR na branch padrão fecha a issue.</Dialog.Description>
    <TextField.Root mt="4" value={text} onChange={event => setText(event.target.value)} placeholder={issue ? 'Buscar PR' : 'Buscar issue'} aria-label={issue ? 'Buscar PR' : 'Buscar issue'}><TextField.Slot><MagnifyingGlassIcon /></TextField.Slot></TextField.Root>
    <ul className="pick-list">
      {items.map(item => (
        <li key={item.id}>
          {issue ? <PullIcon state={(item as Pull).state} isDraft={(item as Pull).isDraft} /> : <IssueIcon state={(item as Issue).state} reason={(item as Issue).stateReason} />}
          <span className="pick-title">{item.title} <span className="muted">#{item.number}</span></span>
          <LinkToggle linked={linked.has(item.id)} label={`#${item.number}`} issueId={issue?.id ?? item.id} pullId={pull?.id ?? item.id} onLink={() => void linkPull(issue?.id ?? item.id, pull?.id ?? item.id)} />
        </li>
      ))}
      {!items.length && <li className="muted">{text ? 'Nada encontrado com essa busca.' : issue ? 'Este repositório não tem PRs abertos.' : 'Este repositório não tem issues abertas.'}</li>}
    </ul>
    <Flex mt="5" justify="end"><Dialog.Close><Button variant="soft" color="gray">Concluir</Button></Dialog.Close></Flex>
  </>
}

function ReopenDialog({ issue, target }: { issue: Issue; target: WorkflowLabel }) {
  const missing = useStore(workspace, state => state.data)
  const needsLabels = target !== 'backlog' && missingLabels(missing, issue.repo).includes(target)
  return <>
    <Dialog.Title>Reabrir a issue #{issue.number}?</Dialog.Title>
    <Dialog.Description size="2">Ela volta para {titles[target]}. O merge que já foi feito continua no histórico do repositório.</Dialog.Description>
    <Actions><Button onClick={() => { closeDialog(); if (needsLabels) ui.set({ dialog: { type: 'labels', issueId: issue.id, target } }); else void moveIssue(issue, target) }}>Reabrir e mover</Button></Actions>
  </>
}

function LabelsDialog({ dialog, issue, target }: { dialog: DialogState; issue: Issue; target: WorkflowLabel }) {
  const data = useStore(workspace, state => state.data), [busy, setBusy] = useState(false)
  const missing = missingLabels(data, issue.repo)
  async function create() {
    setBusy(true)
    const created = await createLabels(issue.repo)
    setBusy(false)
    // Closing the dialog meanwhile cancels the move, and another one may be open by now.
    if (!created || ui.get().dialog !== dialog) return
    closeDialog()
    void moveIssue(issue, target)
  }
  return <>
    <Dialog.Title>Criar labels de status em {issue.repo}?</Dialog.Title>
    <Dialog.Description size="2">O quadro guarda a etapa de cada issue em uma label do GitHub, e este repositório ainda não tem {(missing.length ? missing : workflow).map(labelName).join(', ')}.</Dialog.Description>
    <Actions><Button loading={busy} onClick={() => void create()}>Criar labels e mover</Button></Actions>
  </>
}

function NewIssueDialog({ draft }: { draft?: { repoId: string; title: string; body: string } }) {
  const allRepos = useStore(workspace, state => state.data.repos), prefs = useStore(preferences, state => state)
  const repos = allRepos.filter(repo => repo.hasIssues)
  const preferred = repos.find(repo => repo.name === prefs.boardRepo) ?? repos.find(repo => includes(prefs.board, repo.name)) ?? repos[0]
  // On touch screens, focus would open the keyboard over the form.
  const isTouch = useMedia(touch)
  // Chosen once, by id: a sync that reorders, renames or removes repositories must not send the text to another one.
  const [chosen, setRepo] = useState(draft?.repoId ?? preferred?.id ?? ''), [title, setTitle] = useState(draft?.title ?? ''), [body, setBody] = useState(draft?.body ?? '')
  const repo = repos.find(item => item.id === chosen)
  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!repo || !title.trim()) return
    closeDialog()
    void createIssue(repo, title.trim(), body, () => openDialog({ type: 'new-issue', draft: { repoId: repo.id, title, body } }))
  }
  return (
    <form onSubmit={submit}>
      <Dialog.Title>Nova issue</Dialog.Title>
      <Dialog.Description size="2" color="gray">Ela entra em Backlog no quadro.</Dialog.Description>
      <Flex direction="column" gap="4" mt="4">
        <label><Text as="div" size="2" mb="1">Repositório</Text>
          <Select.Root value={repo?.id ?? ''} onValueChange={setRepo}><Select.Trigger style={{ width: '100%' }} placeholder="Escolha um repositório" /><Select.Content position="popper">{repos.map(item => <Select.Item key={item.id} value={item.id}>{item.name}</Select.Item>)}</Select.Content></Select.Root>
        </label>
        <label><Text as="div" size="2" mb="1">Título</Text><TextField.Root autoFocus={!isTouch} required maxLength={256} value={title} onChange={event => setTitle(event.target.value)} /></label>
        <label><Text as="div" size="2" mb="1">Descrição</Text><TextArea rows={6} value={body} onChange={event => setBody(event.target.value)} /></label>
      </Flex>
      <Actions><Button type="submit" disabled={!repo || !title.trim()}>Criar issue</Button></Actions>
    </form>
  )
}

/** What the board leaves out of Done, with the filters that the board has. */
function UnlinkedDialog({ issues }: { issues: Issue[] }) {
  return <>
    <Dialog.Title>Fechadas sem merge</Dialog.Title>
    <Dialog.Description size="2" color="gray">Estas issues foram fechadas sem o merge de um PR vinculado, então não entram em Done.</Dialog.Description>
    <ul className="pick-list">
      {issues.map(issue => (
        <li key={issue.id}>
          <IssueIcon state={issue.state} reason={issue.stateReason} />
          <span className="pick-title"><a href={issue.url} target="_blank" rel="noopener noreferrer">{issue.title}</a><span className="pick-meta"><RepoName repo={issue.repo} /> <span className="muted">#{issue.number}</span>{issue.pulls.map(pull => <LinkedPull key={pull.id} pull={pull} />)}</span></span>
          {issue.state === 'CLOSED' ? <Button size="1" variant="soft" color="gray" onClick={() => void reopenIssue(issue)}>Reabrir</Button> : <Text size="1" color="gray">Reaberta</Text>}
        </li>
      ))}
    </ul>
    <Flex mt="5" justify="end"><Dialog.Close><Button variant="soft" color="gray">Concluir</Button></Dialog.Close></Flex>
  </>
}

function Content({ dialog }: { dialog: DialogState }) {
  const data = useStore(workspace, state => state.data)
  if (dialog.type === 'new-issue') return <NewIssueDialog draft={dialog.draft} />
  if (dialog.type === 'unlinked') return <UnlinkedDialog issues={dialog.issueIds.flatMap(id => data.issues[id] ?? []).filter(issue => issue.state === 'OPEN' || resolveStatus(issue) === 'exception')} />
  if (dialog.type === 'merge' || dialog.type === 'link-pull') {
    const pull = data.pulls[dialog.pullId]
    if (!pull) return <Gone />
    return dialog.type === 'merge' ? <MergeDialog pull={pull} head={dialog.head} /> : <LinkDialog pull={pull} />
  }
  const issue = data.issues[dialog.issueId]
  if (!issue) return <Gone />
  if (dialog.type === 'link-issue') return <LinkDialog issue={issue} />
  return dialog.type === 'reopen' ? <ReopenDialog issue={issue} target={dialog.target} /> : <LabelsDialog dialog={dialog} issue={issue} target={dialog.target} />
}
const Gone = () => <><Dialog.Title>Item indisponível</Dialog.Title><Dialog.Description size="2">Ele foi movido ou apagado no GitHub.</Dialog.Description><Actions>{null}</Actions></>

export function Dialogs() {
  // At the top on phones, where the keyboard covers the lower half.
  const dialog = useUI(state => state.dialog), align = useMedia(phone) ? 'start' : 'center'
  return <Dialog.Root open={dialog !== null} onOpenChange={open => { if (!open) closeDialog() }}><Dialog.Content maxWidth="520px" size="3" align={align} onOpenAutoFocus={focusWithoutKeyboard}>{dialog && <Content dialog={dialog} />}</Dialog.Content></Dialog.Root>
}
