import { useEffect, useRef, useState } from 'react'
import { Button, Callout, Dialog, Flex, Select, Switch, Text, TextArea, TextField } from '@radix-ui/themes'
import { InfoCircledIcon } from '@radix-ui/react-icons'
import { agentKeys, agentNames, canApprove, isLive, type AgentId, type AgentKey, type Approval, type Machine, type Output, type Run } from '../agents/protocol'
import { resolveStatus } from '../domain/kanban'
import type { Issue, Pull } from '../domain/model'
import { agents, drafts, messageRun, pressKey, readOutput, readReview, startRun, stopRun, type Draft } from '../store/agents'
import { useStore } from '../store/createStore'
import { reviewPull, workspace } from '../store/workspace'
import { AgentLink, RepoName, RunBadge } from './items'
import { closeDialog, requestMove, ui, type Dialog as DialogState } from './state'

/** Why this computer cannot work on the repository, or null when it can. */
function obstacle(machine: Machine, repo: string) {
  if (!machine.online) return 'sem conexão'
  if (machine.scanning && !machine.repos.length) return 'procurando repositórios'
  if (!machine.agents.length) return 'sem agente instalado'
  return machine.repos.some(name => name.toLowerCase() === repo.toLowerCase()) ? null : 'repositório não clonado'
}

const Info = ({ children }: { children: React.ReactNode }) => <Callout.Root size="1" color="gray" mt="4"><Callout.Icon><InfoCircledIcon /></Callout.Icon><Callout.Text>{children}</Callout.Text></Callout.Root>
const Close = ({ children }: { children: string }) => <Dialog.Close><Button type="button" variant="soft" color="gray">{children}</Button></Dialog.Close>

export function StartAgent({ dialog, item }: { dialog: DialogState & { type: 'start-agent' }; item: Issue | Pull }) {
  const status = useStore(agents, state => state.status), machines = useStore(agents, state => state.machines)
  const develop = dialog.kind === 'develop'
  const [chosen, setMachine] = useState(''), [wanted, setAgent] = useState<AgentId | ''>(''), [approval, setApproval] = useState<Approval | ''>('')
  const [publish, setPublish] = useState(false), [move, setMove] = useState(true), [note, setNote] = useState(''), [busy, setBusy] = useState(false)
  // A choice never changes by itself, even if that computer loses the connection.
  const machine = machines.find(option => chosen ? option.id === chosen : obstacle(option, item.repo) === null)
  const agent = machine && obstacle(machine, item.repo) === null ? wanted ? machine.agents.find(id => id === wanted) : machine.agents[0] : undefined
  const repo = useStore(workspace, state => state.data.repos.find(({ name }) => name === item.repo))
  // Anyone can write instructions to the agent in a public issue, even after the dashboard last read it.
  const open = develop && repo?.isPrivate !== true
  const permission = agent && !canApprove(agent) ? 'ask' : approval || (open ? 'ask' : 'auto'), movable = develop && ['backlog', 'ready'].includes(resolveStatus(item as Issue))

  // The first offer becomes the choice, so that it does not change either.
  useEffect(() => { if (machine && agent) { setMachine(machine.id); setAgent(agent) } }, [machine?.id, agent])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!machine || !agent) return
    setBusy(true)
    const run = await startRun({ kind: dialog.kind, repo: item.repo, number: item.number, machine: machine.id, agent, approval: permission, publish, note: note.trim() })
    setBusy(false)
    if (!run) return
    const isOpen = ui.get().dialog === dialog
    if (isOpen) ui.set({ dialog: { type: 'agent-output', runId: run.id } })
    // The latest state: the issue may have moved while the agent was starting.
    const issue = movable && move ? workspace.get().data.issues[item.id] : undefined
    if (issue && (isOpen || !ui.get().dialog) && ['backlog', 'ready'].includes(resolveStatus(issue))) requestMove(issue, 'in-progress')
  }

  const title = <><Dialog.Title>{develop ? `Desenvolver a issue #${item.number}` : `Revisar o PR #${item.number}`} com um agente</Dialog.Title><Dialog.Description size="2" color="gray">{item.title}</Dialog.Description></>
  if (status !== 'online') return <>
    {title}
    <Info>{status === 'connecting' ? 'Procurando os computadores conectados…' : status === 'offline' ? 'O bridge de agentes não está respondendo.' : 'Nenhum computador está conectado a este navegador ainda.'} Você pode abrir a tarefa no agente deste computador e enviá-la com Enter.</Info>
    <Flex gap="3" mt="5" justify="end"><Close>Cancelar</Close><Button variant="soft" onClick={() => { closeDialog(); location.hash = '#/agents' }}>Conectar em Agentes</Button><Button asChild><AgentLink kind={dialog.kind} item={item} /></Button></Flex>
  </>
  return (
    <form onSubmit={event => void submit(event)}>
      {title}
      <Flex direction="column" gap="4" mt="4">
        <label><Text as="div" size="2" mb="1">Computador</Text>
          <Select.Root value={machine?.id ?? ''} onValueChange={id => { setMachine(id); setAgent('') }}><Select.Trigger style={{ width: '100%' }} placeholder="Nenhum disponível" /><Select.Content position="popper">{machines.map(option => { const problem = obstacle(option, item.repo); return <Select.Item key={option.id} value={option.id} disabled={problem !== null}>{option.name}{problem && ` (${problem})`}</Select.Item> })}</Select.Content></Select.Root>
        </label>
        {!machine ? <Text size="2" color="amber">Nenhum computador conectado tem {item.repo} clonado e um agente instalado. Clone o repositório em um deles e use “Procurar de novo” em Agentes.</Text> : !machine.agents.length || obstacle(machine, item.repo) ? <Text size="2" color="amber" role="alert">{machine.name}: {obstacle(machine, item.repo)}. Escolha outro computador.</Text> : <>
          <label><Text as="div" size="2" mb="1">Agente</Text>
            <Select.Root value={agent ?? ''} onValueChange={value => setAgent(value as AgentId)}><Select.Trigger style={{ width: '100%' }} /><Select.Content position="popper">{machine.agents.map(id => <Select.Item key={id} value={id}>{agentNames[id]}</Select.Item>)}</Select.Content></Select.Root>
          </label>
          {develop && <label><Text as="div" size="2" mb="1">Comandos do agente</Text>
            <Select.Root value={permission} onValueChange={value => setApproval(value as Approval)}><Select.Trigger style={{ width: '100%' }} /><Select.Content position="popper"><Select.Item value="auto" disabled={agent && !canApprove(agent)}>Automático, com a verificação do agente</Select.Item><Select.Item value="ask">Perguntar quando precisar de permissão</Select.Item></Select.Content></Select.Root>
          </label>}
          {open && <Text size="1" color="amber">Este repositório é público, e outras pessoas podem escrever na issue. Leia-a no GitHub antes: o texto pode tentar dar ordens ao agente.</Text>}
          <label><Text as="div" size="2" mb="1">Orientação (opcional)</Text><TextArea rows={3} maxLength={4000} value={note} onChange={event => setNote(event.target.value)} placeholder={develop ? 'Ex.: siga a abordagem do segundo comentário' : 'Ex.: olhe com cuidado a migração do banco'} /></label>
          {develop ? <Text as="label" size="2"><Flex gap="2" align="center"><Switch size="1" checked={publish} onCheckedChange={setPublish} />Enviar a branch e abrir um PR em rascunho ao terminar</Flex></Text>
            : <Text as="p" size="2" color="gray">O agente lê o PR isolado: sem rede, sem GitHub e sem executar nada do PR. Quando ele terminar, você lê a revisão, ajusta e decide se publica.</Text>}
          {movable && <Text as="label" size="2"><Flex gap="2" align="center"><Switch size="1" checked={move} onCheckedChange={setMove} />Mover a issue para In Progress no GitHub</Flex></Text>}
        </>}
      </Flex>
      <Flex gap="3" mt="5" justify="end"><Close>Cancelar</Close><Button type="submit" disabled={!agent} loading={busy}>Iniciar agente</Button></Flex>
    </form>
  )
}

const reviewLimit = 65_000
/** What the agent wrote about a PR. Only the person posts it, with the account of the dashboard. */
function ReviewResult({ run }: { run: Run }) {
  const pull = useStore(workspace, ({ data }) => Object.values(data.pulls).find(item => item.number === run.number && item.repo.toLowerCase() === run.repo.toLowerCase()))
  const [draft, setDraft] = useState(() => drafts.get(run.id)), [latest, setLatest] = useState(''), [problem, setProblem] = useState(''), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false)
  const change = (next: Draft) => { drafts.set(run.id, next); setDraft(next) }
  useEffect(() => {
    let over = false
    setLoading(true)
    readReview(run).then(text => {
      if (over) return
      const old = drafts.get(run.id)
      setLatest(text); setProblem('')
      // What the person already changed stays, and the new text is offered next to it.
      if (!old || old.text === old.read) change({ read: text, text, sent: old?.sent ?? '' })
    }, (error: Error) => { if (!over) setProblem(error.message) }).finally(() => { if (!over) setLoading(false) })
    return () => { over = true }
    // It is read again after each turn of the agent, and not when only its message changes.
  }, [run.id, run.state])
  if (!draft) return <Text as="p" size="2" color="gray">{problem || 'Lendo a revisão…'}</Text>
  const text = draft.text.trim(), sent = text !== '' && text === draft.sent
  async function post() {
    setBusy(true)
    // The text may have changed while it was on its way.
    if (await reviewPull(pull!, text, run.commit!)) { const now = drafts.get(run.id); if (now) change({ ...now, sent: text }) }
    setBusy(false)
  }
  return <Flex direction="column" gap="2" mb="4">
    <label><Text as="div" size="2" mb="1">Revisão, em Markdown</Text><TextArea rows={10} value={draft.text} onChange={event => change({ ...draft, text: event.target.value })} /></label>
    {problem && <Text size="1" color="red" role="alert">A versão mais nova não foi lida, e este texto é o anterior. {problem}</Text>}
    {latest && latest !== draft.read && <Text size="1" color="amber">O agente escreveu outra versão. <button type="button" className="text-button" onClick={() => change({ ...draft, read: latest, text: latest })}>Trocar o meu texto por ela</button></Text>}
    {text.length > reviewLimit && <Text size="1" color="amber">O GitHub não aceita um comentário deste tamanho. Reduza {text.length - reviewLimit} caracteres.</Text>}
    {pull && run.commit && pull.headOid !== run.commit && <Text size="1" color="amber">O PR recebeu commits depois desta revisão, que leu o {run.commit.slice(0, 7)}.</Text>}
    <Flex align="center" gap="3"><Button variant="soft" disabled={!pull || !run.commit || !text || text.length > reviewLimit || sent || loading} loading={busy} onClick={() => void post()}>{sent ? 'Publicada' : problem ? 'Publicar a versão anterior' : 'Publicar como comentário no PR'}</Button><Text size="1" color="gray">Leia antes: o agente leu textos de outras pessoas.</Text></Flex>
  </Flex>
}

/** The terminal of the agent, read again while it is open. */
export function AgentOutput({ runId }: { runId: string }) {
  const run = useStore(agents, state => state.runs.find(({ id }) => id === runId)), machines = useStore(agents, state => state.machines)
  const [output, setOutput] = useState<Output | null>(null), [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false), [pressing, setPressing] = useState(false), [seen, setSeen] = useState(''), [round, setRound] = useState(0)
  const box = useRef<HTMLPreElement>(null), follow = useRef(true)
  const live = run !== undefined && isLive(run.state), known = run !== undefined, waiting = run?.state === 'blocked' || run?.state === 'starting'
  // Reading the history of an idle agent scrolls its terminal, where the person may be writing: once is enough.
  const changing = live && run.state !== 'idle'
  useEffect(() => {
    if (!known) return
    let timer = 0, over = false
    const read = async () => {
      const current = agents.get().runs.find(({ id }) => id === runId)
      try { if (current) { const next = await readOutput(current); if (!over) { setOutput(next); setError('') } } } catch (cause) { if (!over) setError((cause as Error).message) }
      if (!over && changing) timer = window.setTimeout(() => void read(), 2_000)
    }
    void read()
    return () => { over = true; clearTimeout(timer) }
  }, [runId, changing, waiting, known, round])
  // A question that has just appeared takes no answer yet: the click may be about the one before. One behind an error was not seen.
  useEffect(() => {
    setSeen('')
    if (error) return
    const timer = window.setTimeout(() => setSeen(output?.screen ?? ''), 700)
    return () => clearTimeout(timer)
  }, [output?.screen, error])
  // Follows the end of the output, unless the person scrolled up to read.
  useEffect(() => { if (follow.current && box.current) box.current.scrollTop = box.current.scrollHeight }, [output])

  if (!run) return <><Dialog.Title>Execução indisponível</Dialog.Title><Dialog.Description size="2">Ela saiu da lista, ou o computador perdeu a conexão.</Dialog.Description><Flex mt="5" justify="end"><Close>Fechar</Close></Flex></>
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    if (await messageRun(run!, message.trim())) { setMessage(''); setRound(value => value + 1) }
    setBusy(false)
  }
  async function press(key: AgentKey) {
    setPressing(true)
    const next = await pressKey(run!, key, output?.screen ?? '')
    // After a refusal, the screen that the person saw is no longer there.
    if (next) { setOutput(next); setError('') } else setRound(value => value + 1)
    setPressing(false)
  }
  return <>
    <Dialog.Title>{run.kind === 'develop' ? 'Issue' : 'Revisão do PR'} #{run.number}</Dialog.Title>
    <Dialog.Description size="2" color="gray">{agentNames[run.agent]} em {machines.find(({ id }) => id === run.machine)?.name ?? run.machine}, na pasta <code>{run.folder}</code></Dialog.Description>
    <Flex align="center" gap="3" mt="3" wrap="wrap"><RunBadge run={run} /><RepoName repo={run.repo} />{live && run.message && <Text size="1" color="gray">{run.message}</Text>}</Flex>
    {run.state === 'blocked' && <Info>O agente espera uma resposta. Leia a pergunta abaixo e responda com as teclas, ou use <code>hc attach {run.id}</code> no computador do bridge.{run.agent === 'opencode' && ' No OpenCode, a opção marcada só aparece no terminal: ao abrir a pergunta, Enter permite uma vez.'}</Info>}
    {run.state === 'starting' && <Info>Se o agente fizer uma pergunta ao abrir, como confiar na pasta, responda com as teclas abaixo.</Info>}
    <pre ref={box} className="agent-output" tabIndex={0} aria-label="Terminal do agente" onScroll={event => { const { scrollTop, scrollHeight, clientHeight } = event.currentTarget; follow.current = scrollHeight - scrollTop - clientHeight < 24 }}>{error || (output?.text ?? 'Lendo o terminal…')}</pre>
    {waiting && <Flex gap="2" mb="3" role="group" aria-label="Teclas do terminal">{(Object.keys(agentKeys) as AgentKey[]).map(key => <Button key={key} size="1" variant="soft" color="gray" disabled={pressing || error !== '' || !output?.screen || output.screen !== seen} onClick={() => void press(key)}>{agentKeys[key]}</Button>)}</Flex>}
    {run.kind === 'review' && !waiting && run.state !== 'working' && <ReviewResult run={run} />}
    {live && <form onSubmit={event => void submit(event)}><Flex gap="2"><TextField.Root style={{ flex: 1 }} value={message} maxLength={4000} onChange={event => setMessage(event.target.value)} placeholder="Mensagem para o agente" aria-label="Mensagem para o agente" /><Button type="submit" variant="soft" disabled={!message.trim() || waiting} loading={busy}>Enviar</Button></Flex></form>}
    <Flex gap="3" mt="5" justify="end">{live && <Button variant="soft" color="red" onClick={() => void stopRun(run)}>Encerrar agente</Button>}<Close>Fechar</Close></Flex>
  </>
}
