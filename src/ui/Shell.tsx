import { Avatar, Button, Callout, DropdownMenu, IconButton, TabNav, Tooltip } from '@radix-ui/themes'
import { ColumnsIcon, DashboardIcon, ExclamationTriangleIcon, ExitIcon, PlusIcon, ReloadIcon } from '@radix-ui/react-icons'
import { useStore } from '../store/createStore'
import { preferences } from '../store/preferences'
import { disconnect, session } from '../store/session'
import { resetWorkspace, sync, workspace } from '../store/workspace'
import { timeAgo } from './format'
import { BrandMark, IssuesGlyph, PullsGlyph } from './icons'
import { phone, useMedia } from './media'
import { openDialog, useUI } from './state'

export const routes = [
  { path: '/kanban', name: 'Quadro', Icon: ColumnsIcon },
  { path: '/issues', name: 'Issues', Icon: IssuesGlyph },
  { path: '/pulls', name: 'Pull requests', short: 'PRs', Icon: PullsGlyph },
  { path: '/resumo', name: 'Resumo', Icon: DashboardIcon },
]

function Tabs({ bar }: { bar?: boolean }) {
  const route = useUI(state => state.route)
  return <div className={bar ? 'tab-bar' : 'tabs'}><TabNav.Root size="2" aria-label="Seções">{routes.map(({ path, name, short, Icon }) => <TabNav.Link key={path} href={`#${path}`} active={route === path} data-path={path}>{bar && <Icon />}{bar ? short ?? name : name}</TabNav.Link>)}</TabNav.Root></div>
}

function syncText(syncedAt: number | null) { return syncedAt ? `Sincronizado ${timeAgo(syncedAt)}` : 'Ainda não sincronizado' }

function SyncButton() {
  const syncing = useStore(workspace, state => state.syncing), syncedAt = useStore(workspace, state => state.syncedAt)
  return <Tooltip content={syncing === 'full' ? 'Sincronizando com o GitHub' : syncedAt ? `${syncText(syncedAt)}. Atualiza sozinho a cada minuto.` : 'Sincronizar'}><IconButton variant="ghost" color="gray" aria-label="Sincronizar" onClick={() => void sync('full')}><ReloadIcon className={syncing === 'full' ? 'spin' : undefined} /></IconButton></Tooltip>
}

function AccountMenu() {
  const account = useStore(session, state => state.account), syncedAt = useStore(workspace, state => state.syncedAt)
  if (!account) return null
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger><button className="account" aria-label={`Conta ${account.login}`}><Avatar size="1" radius="full" src={account.avatarUrl} fallback={account.login[0]!.toUpperCase()} /></button></DropdownMenu.Trigger>
      <DropdownMenu.Content align="end" size="1">
        <DropdownMenu.Label>@{account.login}</DropdownMenu.Label>
        <DropdownMenu.Label className="touch-only">{syncText(syncedAt)}</DropdownMenu.Label>
        <DropdownMenu.Item asChild><a href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noopener noreferrer">Gerenciar tokens no GitHub</a></DropdownMenu.Item>
        <DropdownMenu.Separator />
        <DropdownMenu.Item color="red" onSelect={() => { resetWorkspace(); disconnect() }}>Desconectar e apagar dados<ExitIcon className="menu-end" /></DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  )
}

export function Shell({ children }: { children: React.ReactNode }) {
  // Below the content on phones, so that the focus follows the order on the screen.
  const tabsBelow = useMedia(phone)
  const error = useStore(workspace, state => state.error), warning = useStore(workspace, state => state.warning), storage = useStore(preferences, state => state.error)
  return (
    <div className="shell">
      <a className="skip" href="#main" onClick={event => { event.preventDefault(); document.getElementById('main')?.focus() }}>Ir para o conteúdo</a>
      <header className="topbar">
        <a className="brand" href="#/kanban"><BrandMark /><span>github-kanban</span></a>
        {!tabsBelow && <Tabs />}
        <div className="topbar-end">
          <Button size="2" onClick={() => openDialog({ type: 'new-issue' })}><PlusIcon /><span className="wide-label">Nova issue</span></Button>
          <SyncButton /><AccountMenu />
        </div>
      </header>
      {error && <Callout.Root role="alert" size="1" color="red" className="banner"><Callout.Icon><ExclamationTriangleIcon /></Callout.Icon><Callout.Text>{error} <button className="text-button" onClick={() => void sync('full')}>Tentar de novo</button></Callout.Text></Callout.Root>}
      {!error && (warning || storage) && <Callout.Root role="status" size="1" color="amber" className="banner"><Callout.Icon><ExclamationTriangleIcon /></Callout.Icon><Callout.Text>{warning || storage}</Callout.Text></Callout.Root>}
      <main id="main" tabIndex={-1}>{children}</main>
      {tabsBelow && <Tabs bar />}
    </div>
  )
}
