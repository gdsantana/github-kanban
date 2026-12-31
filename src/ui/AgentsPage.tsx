import { useState } from 'react'
import { Badge, Button, Heading, IconButton, Select, Text, TextArea, TextField, Tooltip } from '@radix-ui/themes'
import { Cross2Icon, DesktopIcon, ReloadIcon } from '@radix-ui/react-icons'
import { instructionLimit, linkAgents, type LinkAgent, type LinkSettings } from '../agents/links'
import { agentNames, defaultOrigins, isLive, type Machine, type Run } from '../agents/protocol'
import { agents, canAlert, connectBridge, forgetBridge, refresh, removeRun } from '../store/agents'
import { useStore } from '../store/createStore'
import { preferences } from '../store/preferences'
import { workspace } from '../store/workspace'
import { plural, timeAgo } from './format'
import { RepoName, RunBadge } from './items'
import { openDialog } from './state'

const command = `npm run bridge${defaultOrigins.includes(location.origin) ? '' : ` -- --origin ${location.origin}`}`

function Connect() {
  const status = useStore(agents, state => state.status), error = useStore(agents, state => state.error), [code, setCode] = useState('')
  return (
    <div className="agents-connect">
      <Text as="p" size="2">Inicie agentes nos seus computadores a partir de uma issue ou de um PR. O bridge roda neste computador e alcança os outros pelo <code>hc</code>. O token do GitHub não é enviado a ele, e o código abaixo nunca sai desta página.</Text>
      <Text as="p" size="2">1. Na pasta do github-kanban, neste computador:</Text>
      <code className="agent-command">{command}</code>
      <Text as="p" size="2">2. Cole aqui o código que ele mostrar. O navegador pode pedir permissão para acessar este dispositivo.</Text>
      <form onSubmit={event => { event.preventDefault(); void connectBridge(code) }}><TextField.Root type="password" autoComplete="off" required value={code} onChange={event => setCode(event.target.value)} placeholder="Código de conexão" aria-label="Código de conexão" /><Button type="submit" disabled={!code.trim()} loading={status === 'connecting'}>Conectar</Button></form>
      {error && <Text as="p" size="2" color="red" role="alert">{error}</Text>}
    </div>
  )
}

function MachineRow({ machine }: { machine: Machine }) {
  return (
    <li className="row">
      <DesktopIcon className="state" aria-hidden />
      <div className="row-main">
        <div className="row-title">{machine.name}{machine.id === 'local' && <span className="muted">este computador</span>}</div>
        <div className="row-meta">{machine.problem ? <span>{machine.problem}</span> : machine.scanning && !machine.repos.length ? <span>Procurando repositórios…</span> : <span title={machine.repos.join('\n')}>{plural(machine.repos.length, 'repositório clonado', 'repositórios clonados')}</span>}</div>
      </div>
      <div className="row-end">{machine.agents.map(id => <Badge key={id} color="gray">{agentNames[id]}</Badge>)}<Badge color={machine.online ? 'green' : 'gray'}>{machine.online ? 'Conectado' : 'Sem conexão'}</Badge></div>
    </li>
  )
}

function RunRow({ run, machine }: { run: Run; machine: string }) {
  const title = useStore(workspace, ({ data }) => Object.values<{ repo: string; number: number; title: string }>(run.kind === 'develop' ? data.issues : data.pulls).find(item => item.number === run.number && item.repo.toLowerCase() === run.repo.toLowerCase())?.title)
  const name = `${run.kind === 'develop' ? 'Issue' : 'Revisão do PR'} #${run.number}`
  return (
    <li className="row">
      <div className="row-main">
        <div className="row-title"><button className="text-button" onClick={() => openDialog({ type: 'agent-output', runId: run.id })}>{name}{title && `: ${title}`}</button></div>
        <div className="row-meta"><RepoName repo={run.repo} /><span>{agentNames[run.agent]}</span><span>{machine}</span><time dateTime={new Date(run.startedAt).toISOString()}>{timeAgo(run.startedAt)}</time>{isLive(run.state) && run.message && <span>{run.message}</span>}</div>
      </div>
      <div className="row-end"><RunBadge run={run} />{!isLive(run.state) && <Tooltip content="Tirar da lista"><IconButton size="1" variant="ghost" color="gray" aria-label={`Tirar ${name} da lista`} onClick={() => void removeRun(run)}><Cross2Icon /></IconButton></Tooltip>}</div>
    </li>
  )
}

/** Kept with the other preferences of the account, in this browser. */
function LinkOptions() {
  const links = useStore(preferences, state => state.links), change = (values: Partial<LinkSettings>) => preferences.set(state => ({ links: { ...state.links, ...values } }))
  return (
    <section aria-label="Abrir por link"><h2 className="group-title">Abrir por link</h2>
      <div className="agents-connect">
        <Text as="p" size="2">“Abrir no {agentNames[links.agent]}”, no menu de uma issue ou PR, abre o agente deste computador com a tarefa já escrita. Não precisa do bridge. Confira o texto e tecle Enter para começar.</Text>
        <Text as="p" size="2" color="amber">Pelo link valem as permissões que o agente já tem neste computador, sem o isolamento do bridge. Para revisar PRs de outras pessoas, prefira “Revisar com agente…”.</Text>
        <label><Text as="div" size="2" mb="1">Agente dos links</Text><Select.Root value={links.agent} onValueChange={value => change({ agent: value as LinkAgent })}><Select.Trigger /><Select.Content position="popper">{linkAgents.map(id => <Select.Item key={id} value={id}>{agentNames[id]}</Select.Item>)}</Select.Content></Select.Root></label>
        <label><Text as="div" size="2" mb="1">Instruções para desenvolver</Text><TextArea rows={3} maxLength={instructionLimit} value={links.develop} onChange={event => change({ develop: event.target.value })} placeholder="Ex.: use /pr-worktree para criar a worktree" /></label>
        <label><Text as="div" size="2" mb="1">Instruções para revisar</Text><TextArea rows={3} maxLength={instructionLimit} value={links.review} onChange={event => change({ review: event.target.value })} placeholder="Ex.: responda em português, só com problemas importantes" /></label>
      </div>
    </section>
  )
}

export function AgentsPage() {
  const { status, error, machines, runs } = useStore(agents, state => state), scanning = machines.some(machine => machine.scanning), [alerts, setAlerts] = useState(canAlert)
  const connected = status === 'online' || status === 'offline' || machines.length > 0
  return (
    <div className="page agents-page">
      <div className="section-bar">
        <Heading as="h1" size="4">Agentes</Heading>
        {connected && <div className="filters">
          <Button variant="soft" color="gray" loading={scanning} onClick={() => void refresh({ rescan: true })}><ReloadIcon />Procurar de novo</Button>
          {!alerts && typeof Notification !== 'undefined' && <Button variant="soft" color="gray" onClick={() => void Notification.requestPermission().then(() => setAlerts(canAlert()))}>Avisar neste navegador</Button>}
          <Button variant="ghost" color="gray" onClick={() => forgetBridge()}>Desconectar</Button>
        </div>}
      </div>
      {!connected ? <Connect /> : status === 'offline' && !machines.length ? <div className="agents-connect"><Text as="p" size="2" role="alert">{error}</Text><code className="agent-command">{command}</code></div> : <>
        {status === 'offline' && <p className="list-empty" role="alert">{error}</p>}
        <section aria-label="Execuções"><h2 className="group-title">Execuções <span className="muted">{runs.length}</span></h2>
          {runs.length ? <ul className="rows">{runs.map(run => <RunRow key={run.id} run={run} machine={machines.find(({ id }) => id === run.machine)?.name ?? run.machine} />)}</ul> : <p className="list-empty">Nenhum agente iniciado. Use “Desenvolver com agente” no menu de uma issue ou “Revisar com agente” no de um PR.</p>}
        </section>
        <section aria-label="Computadores"><h2 className="group-title">Computadores <span className="muted">{machines.length}</span></h2><ul className="rows">{machines.map(machine => <MachineRow key={machine.id} machine={machine} />)}</ul></section>
      </>}
      <LinkOptions />
    </div>
  )
}
