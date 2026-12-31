import { useState } from 'react'
import { Button, Callout, Flex, Heading, Link, RadioCards, Table, Text, TextField } from '@radix-ui/themes'
import { ExclamationTriangleIcon } from '@radix-ui/react-icons'
import { useStore } from '../store/createStore'
import { connect, session } from '../store/session'
import { BrandMark } from './icons'
import { Scene } from './Scene'

const tokenUrl = 'https://github.com/settings/personal-access-tokens/new?name=GitHub+Kanban&description=Issues%2C+PRs+e+Kanban&expires_in=90&issues=write&pull_requests=write&contents=write&statuses=read'
const permissions = [
  ['Issues', 'Read and write', 'Criar, mover, fechar e reabrir issues'],
  ['Pull requests', 'Read and write', 'Listar, fechar e vincular PRs'],
  ['Contents', 'Read and write', 'Fazer merge. Sem ela, todo o resto funciona'],
  ['Commit statuses', 'Read', 'Mostrar o resultado do CI (opcional)'],
]

function TokenForm() {
  const message = useStore(session, state => state.message)
  const [token, setToken] = useState(''), [keep, setKeep] = useState('session'), [busy, setBusy] = useState(false), [error, setError] = useState('')
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true); setError('')
    try { await connect(token.trim(), keep === 'browser'); location.hash = '#/kanban' }
    catch (cause) { setError((cause as Error).message); setBusy(false) }
  }
  return (
    <form onSubmit={submit}>
      <Flex direction="column" gap="4">
        <label><Text as="div" size="2" mb="1">Token de acesso</Text><TextField.Root size="3" type="password" autoComplete="off" required placeholder="github_pat_…" value={token} disabled={busy} onChange={event => setToken(event.target.value)} /></label>
        <RadioCards.Root size="1" columns={{ initial: '1', sm: '2' }} value={keep} onValueChange={setKeep} aria-label="Onde guardar o token">
          <RadioCards.Item value="session"><Flex direction="column" width="100%"><Text size="2">Só nesta sessão</Text><Text size="1" color="gray">Fica na memória. Recarregar a página pede o token de novo.</Text></Flex></RadioCards.Item>
          <RadioCards.Item value="browser"><Flex direction="column" width="100%"><Text size="2">Lembrar neste navegador</Text><Text size="1" color="gray">Abre na hora, com token e dados salvos aqui. Quem acessar este perfil do navegador pode lê-los.</Text></Flex></RadioCards.Item>
        </RadioCards.Root>
        {(error || message) && <Callout.Root role="alert" size="1" color="red"><Callout.Icon><ExclamationTriangleIcon /></Callout.Icon><Callout.Text>{error || message}</Callout.Text></Callout.Root>}
        <Button size="3" type="submit" loading={busy}>Conectar</Button>
      </Flex>
    </form>
  )
}

export function HomePage() {
  return (
    <div className="home">
      <header className="topbar home-bar"><a className="brand" href="#/"><BrandMark /><span>github-kanban</span></a></header>
      <main id="main">
        <Scene />
        <div className="home-start">
          <section className="home-section home-intro">
            <Heading as="h1" size="8">Todos os seus repositórios em um quadro só</Heading>
            <Text as="p" size="3" color="gray">Veja as issues e os pull requests de todos os projetos, mova, feche, vincule e faça merge sem abrir uma aba para cada repositório.</Text>
          </section>
          <section className="home-section">
            <Heading as="h2" size="4" mb="4">Conectar ao GitHub</Heading>
            <TokenForm />
          </section>
          <section className="home-section">
            <Flex justify="between" align="baseline" gap="2" wrap="wrap" mb="4"><Heading as="h2" size="4">Permissões do token</Heading><Link href={tokenUrl} target="_blank" rel="noopener noreferrer" size="2" color="amber">Criar token com estas permissões</Link></Flex>
            <Table.Root size="1" variant="surface"><Table.Header><Table.Row><Table.ColumnHeaderCell>Permissão</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Acesso</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Para quê</Table.ColumnHeaderCell></Table.Row></Table.Header>
              <Table.Body>{permissions.map(([name, access, use]) => <Table.Row key={name}><Table.RowHeaderCell>{name}</Table.RowHeaderCell><Table.Cell>{access}</Table.Cell><Table.Cell><Text color="gray">{use}</Text></Table.Cell></Table.Row>)}</Table.Body>
            </Table.Root>
            <Text as="p" size="2" color="gray" mt="3">Em Repository access, escolha os repositórios que quer acompanhar.</Text>
          </section>
        </div>
        <section className="home-section home-notes" aria-label="Como funciona">
          <div><Heading as="h2" size="3">Sem servidor</Heading><Text as="p" size="2" color="gray">O navegador fala direto com api.github.com. O token não passa por mais ninguém.</Text></div>
          <div><Heading as="h2" size="3">Etapas em labels</Heading><Text as="p" size="2" color="gray">Backlog, Ready e In Progress são labels status:* das issues. In Review e Done vêm dos PRs vinculados.</Text></div>
          <div><Heading as="h2" size="3">Ações na hora</Heading><Text as="p" size="2" color="gray">A tela muda no clique e o GitHub confirma depois. Se ele recusar, a mudança volta e você vê o motivo.</Text></div>
        </section>
      </main>
      <footer className="home-footer"><Text size="1" color="gray">Projeto independente do GitHub.</Text><Link size="1" color="gray" href="https://github.com/gdsantana/github-kanban" target="_blank" rel="noopener noreferrer">Código no GitHub</Link></footer>
    </div>
  )
}
