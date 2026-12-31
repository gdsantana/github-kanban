import { fetchViewer } from '../github/api'
import { GitHubError, setToken } from '../github/client'
import { clearSnapshots } from './cache'
import { createStore } from './createStore'
import { bridgeTokenKey, readJSON, readStorage, writeStorage } from './storage'

export interface Account { id: number; login: string; avatarUrl: string }
export const session = createStore<{ account: Account | null; remembered: boolean; message: string }>({ account: null, remembered: false, message: '' })

const tokenKey = 'github-kanban:v1:token'
const accountKey = 'github-kanban:v2:account'

/** Only the last attempt to connect counts, whatever the order of the answers. */
let attempt = 0

function save(token: string | null, account: Account | null) {
  try {
    writeStorage(tokenKey, token)
    writeStorage(accountKey, account && JSON.stringify(account))
  } catch (error) {
    // A token that was saved without the rest would connect by itself on the next visit.
    for (const key of [tokenKey, accountKey]) try { writeStorage(key, null) } catch { /* Nothing was saved. */ }
    throw error
  }
}

export async function connect(token: string, remember: boolean) {
  if (!/^github_pat_[A-Za-z0-9_]+$/.test(token)) throw new Error('Informe um token fine-grained. Ele começa com github_pat_.')
  const current = ++attempt, account = await fetchViewer(token)
  if (current !== attempt) return
  // The code of the bridge belongs to the remembered session that this one replaces.
  if (!remember || savedAccount()?.id !== account.id) writeStorage(bridgeTokenKey, null)
  save(remember ? token : null, remember ? account : null)
  setToken(token)
  session.set({ account, remembered: remember, message: '' })
}

/** Ends the session in this tab only. */
function forget(message = '') {
  attempt++
  setToken('')
  session.set({ account: null, remembered: false, message })
}
export function disconnect(message = '') {
  forget(message)
  void clearSnapshots()
  try { writeStorage(bridgeTokenKey, null) } finally { save(null, null) }
}

function savedAccount(): Account | null {
  const saved = readJSON(accountKey) as Partial<Account> | null
  return typeof saved?.id === 'number' && typeof saved.login === 'string' && typeof saved.avatarUrl === 'string' ? saved as Account : null
}

/** Opens the last account at once and checks the token in the background. */
export async function restoreSession() {
  const token = readStorage(tokenKey)
  if (!token) return
  const current = ++attempt, saved = savedAccount()
  // Another tab may disconnect or change the account before the answer arrives.
  const isOver = () => current !== attempt || readStorage(tokenKey) !== token
  if (saved) { setToken(token); session.set({ account: saved, remembered: true, message: '' }) }
  try {
    const account = await fetchViewer(token)
    if (isOver()) return
    save(token, account)
    if (account.id !== saved?.id) { setToken(token); session.set({ account, remembered: true, message: '' }) }
  } catch (error) {
    if (isOver()) return
    if (error instanceof GitHubError && error.status === 401) disconnect(error.message)
    else if (!saved) session.set({ message: (error as Error).message })
  }
}

/** False after another tab disconnected, even before its event arrives here. */
export const mayStoreData = () => session.get().remembered && readStorage(tokenKey) !== null

/** Follows a remembered session that another tab ended or changed. */
export function followOtherTabs() {
  const onStorage = (event: StorageEvent) => {
    if ((event.key !== null && event.key !== tokenKey) || !session.get().remembered) return
    forget()
    void restoreSession()
  }
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}
