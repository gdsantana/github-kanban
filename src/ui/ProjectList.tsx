import { useState } from 'react'
import { Button, Checkbox, Flex, Popover, Switch, Text, TextField } from '@radix-ui/themes'
import { MagnifyingGlassIcon, MixerHorizontalIcon } from '@radix-ui/react-icons'
import { useStore } from '../store/createStore'
import { includes, preferences, repoColor, scopeOf, toggleRepo, type View } from '../store/preferences'
import { workspace } from '../store/workspace'
import { focusWithoutKeyboard } from './media'

const names: Record<View, string> = { board: 'no quadro', issues: 'nas issues', pulls: 'nos pull requests' }

/** Chooses the repositories of a view. Everything is loaded already, so the answer is immediate. */
export function ProjectList({ view }: { view: View }) {
  const data = useStore(workspace, state => state.data), loaded = useStore(workspace, state => state.ready.repos), prefs = useStore(preferences, state => state)
  const [text, setText] = useState(''), [showEmpty, setShowEmpty] = useState(false)
  const scope = scopeOf(prefs, view), follows = view === 'pulls' && prefs.pulls === null
  const counts = new Map<string, number>()
  for (const item of Object.values(view === 'pulls' ? data.pulls : data.issues)) if (item.state === 'OPEN') counts.set(item.repo, (counts.get(item.repo) ?? 0) + 1)
  const found = data.repos.filter(repo => repo.name.toLowerCase().includes(text.trim().toLowerCase())).sort((a, b) => (counts.get(b.name) ?? 0) - (counts.get(a.name) ?? 0))
  const empty = found.filter(repo => !counts.has(repo.name)), shown = showEmpty || text ? found : found.filter(repo => counts.has(repo.name))
  return (
    <div className="projects">
      {view === 'pulls' && <Text as="label" size="2" className="follow"><Switch size="1" checked={follows} onCheckedChange={checked => preferences.set({ pulls: checked ? null : { ...prefs.issues } })} />Mesmos projetos das issues</Text>}
      <Flex gap="2" align="center" className="project-tools">
        <TextField.Root size="1" className="grow" value={text} onChange={event => setText(event.target.value)} placeholder="Buscar projeto" aria-label="Buscar projeto"><TextField.Slot><MagnifyingGlassIcon /></TextField.Slot></TextField.Root>
        <Button size="1" variant="soft" color="gray" disabled={follows} onClick={() => preferences.set({ [view]: { base: 'all', except: [] } })}>Todos</Button>
        <Button size="1" variant="soft" color="gray" disabled={follows} onClick={() => preferences.set({ [view]: { base: 'none', except: [] } })}>Nenhum</Button>
      </Flex>
      <ul aria-label={`Projetos ${names[view]}`}>
        {shown.map(repo => (
          <li key={repo.id}>
            <label className="project"><Checkbox size="1" color="gray" highContrast checked={includes(scope, repo.name)} disabled={follows} onCheckedChange={() => toggleRepo(view, repo.name)} /><span className="project-name" title={repo.name}>{repo.name.startsWith(`${data.repos[0]?.name.split('/')[0]}/`) ? repo.name.slice(repo.name.indexOf('/') + 1) : repo.name}</span></label>
            <span className="project-count">{counts.get(repo.name) ?? 0}</span>
            <input type="color" value={repoColor(prefs, repo.name)} aria-label={`Cor de ${repo.name}`} title="Mudar cor" onChange={event => preferences.set({ colors: { ...prefs.colors, [repo.name]: event.target.value } })} />
          </li>
        ))}
        {!shown.length && <li className="muted">{!loaded ? 'Carregando projetos' : !data.repos.length ? 'O token não dá acesso a nenhum repositório. Confira Repository access no GitHub.' : text ? 'Nenhum projeto com esse nome.' : 'Nenhum projeto com itens abertos.'}</li>}
      </ul>
      {!text && empty.length > 0 && <Button size="1" variant="ghost" color="gray" onClick={() => setShowEmpty(!showEmpty)}>{showEmpty ? 'Ocultar projetos sem itens abertos' : `Mostrar ${empty.length} sem itens abertos`}</Button>}
    </div>
  )
}

export function ProjectsButton({ view, className }: { view: View; className?: string }) {
  return (
    <Popover.Root>
      <Popover.Trigger><Button variant="soft" color="gray" className={`projects-button ${className ?? ''}`}><MixerHorizontalIcon /><span className="wide-label">Projetos</span></Button></Popover.Trigger>
      <Popover.Content width="340px" size="2" align="end" className="projects-popover" onOpenAutoFocus={focusWithoutKeyboard}><ProjectList view={view} /></Popover.Content>
    </Popover.Root>
  )
}
