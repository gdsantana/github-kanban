import { useEffect, useLayoutEffect } from 'react'
import { Theme } from '@radix-ui/themes'
import { startAgents } from '../store/agents'
import { useStore } from '../store/createStore'
import { loadPreferences } from '../store/preferences'
import { followOtherTabs, session } from '../store/session'
import { startWorkspace, sync } from '../store/workspace'
import { AgentsPage } from './AgentsPage'
import { BoardPage } from './BoardPage'
import { Dialogs } from './Dialogs'
import { HomePage } from './HomePage'
import { IssuesPage, PullsPage } from './ListPages'
import { Shell, routes } from './Shell'
import { closeDialog, openDialog, ui, useUI } from './state'
import { Toasts } from './Toasts'

function onKey(event: KeyboardEvent) {
  const target = event.target as HTMLElement
  if (event.ctrlKey || event.metaKey || event.altKey || ui.get().dialog || target.closest('input, textarea, select, [contenteditable], [role="menu"], [role="listbox"], [role="dialog"]')) return
  const route = routes[Number(event.key) - 1]
  if (route) location.hash = `#${route.path}`
  else if (event.key === '/') { event.preventDefault(); document.querySelector<HTMLInputElement>('input[data-search], [data-search] input')?.focus() }
  else if (event.key === 'n') { event.preventDefault(); openDialog({ type: 'new-issue' }) }
  else if (event.key === 'r') void sync('full')
}

function Workspace({ accountId }: { accountId: number }) {
  const route = useUI(state => state.route)
  useLayoutEffect(() => { loadPreferences(accountId); const stop = startWorkspace(accountId); return () => { stop(); closeDialog() } }, [accountId])
  useEffect(startAgents, [accountId])
  useEffect(() => { document.addEventListener('keydown', onKey); return () => document.removeEventListener('keydown', onKey) }, [])
  useEffect(() => { if (!routes.some(({ path }) => path === route)) location.replace('#/kanban') }, [route])
  return <><Shell>{route === '/issues' ? <IssuesPage /> : route === '/pulls' ? <PullsPage /> : route === '/agents' ? <AgentsPage /> : <BoardPage />}</Shell><Dialogs /></>
}

export function App() {
  const account = useStore(session, state => state.account)
  useEffect(followOtherTabs, [])
  return <Theme appearance="dark" accentColor="pink" grayColor="gray" radius="small" panelBackground="solid">{account ? <Workspace key={account.id} accountId={account.id} /> : <HomePage />}<Toasts /></Theme>
}
