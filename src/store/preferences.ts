import { instructionLimit, linkAgents, type LinkSettings } from '../agents/links'
import { tones } from '../theme/tones'
import { createStore } from './createStore'
import { readJSON, writeStorage } from './storage'

/** `all` also takes in repositories created later; `except` holds the ones that differ from the base. */
export interface Scope { base: 'all' | 'none'; except: string[] }
export type View = 'board' | 'issues' | 'pulls'
export interface Preferences { version: 2; board: Scope; issues: Scope; /** null follows the issues. */ pulls: Scope | null; /** Chosen by hand. */ colors: Record<string, string>; /** Position in the project colors, given on first sight so that it stays the same. */ tones: Record<string, number>; boardRepo: string; links: LinkSettings }

const defaults: Preferences = { version: 2, board: { base: 'all', except: [] }, issues: { base: 'all', except: [] }, pulls: null, colors: {}, tones: {}, boardRepo: 'all', links: { agent: 'claude', develop: '', review: '' } }
export const preferences = createStore<Preferences & { error: string }>({ ...defaults, error: '' })

export const includes = (scope: Scope, repo: string) => (scope.base === 'all') !== scope.except.includes(repo)
export const scopeOf = (prefs: Preferences, view: View) => view === 'pulls' ? prefs.pulls ?? prefs.issues : prefs[view]
export function toggleRepo(view: View, repo: string) {
  preferences.set(prefs => {
    const { base, except } = scopeOf(prefs, view)
    return { [view]: { base, except: except.includes(repo) ? except.filter(name => name !== repo) : [...except, repo] } }
  })
}

export const repoColor = (prefs: Preferences, repo: string) => prefs.colors[repo] ?? tones[(prefs.tones[repo] ?? 0) % tones.length]!
export function assignTones(repos: string[]) {
  const { tones: given } = preferences.get(), missing = repos.filter(repo => !(repo in given))
  if (!missing.length) return
  const first = Object.keys(given).length
  preferences.set({ tones: { ...given, ...Object.fromEntries(missing.map((repo, index) => [repo, first + index])) } })
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const repoNames = (value: unknown) => Array.isArray(value) ? value.filter((name): name is string => typeof name === 'string' && /^[\w.-]+\/[\w.-]+$/.test(name)) : []
function readScope(value: unknown, fallback: Scope): Scope {
  return isRecord(value) && (value.base === 'all' || value.base === 'none') ? { base: value.base, except: repoNames(value.except) } : fallback
}
const readColors = (value: unknown) => Object.fromEntries(Object.entries(isRecord(value) ? value : {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && /^#[0-9a-f]{6}$/i.test(entry[1])))

function readLinks(value: unknown): LinkSettings {
  if (!isRecord(value)) return defaults.links
  const text = (field: unknown) => typeof field === 'string' ? field.slice(0, instructionLimit) : ''
  return { agent: linkAgents.find(agent => agent === value.agent) ?? defaults.links.agent, develop: text(value.develop), review: text(value.review) }
}

/** Version 1 stored a color for every repository; these are the ones it picked by itself. */
const v1Palette = ['#3fb950', '#ab7df8', '#db6d28', '#4493f8', '#db61a2', '#d29922']

export function parsePreferences(saved: unknown, v1: unknown): Preferences {
  if (isRecord(saved) && saved.version === 2) return {
    version: 2,
    board: readScope(saved.board, defaults.board),
    issues: readScope(saved.issues, defaults.issues),
    pulls: saved.pulls === null ? null : readScope(saved.pulls, defaults.issues),
    colors: readColors(saved.colors),
    tones: Object.fromEntries(Object.entries(isRecord(saved.tones) ? saved.tones : {}).filter((entry): entry is [string, number] => Number.isInteger(entry[1]) && (entry[1] as number) >= 0)),
    boardRepo: typeof saved.boardRepo === 'string' ? saved.boardRepo : 'all',
    links: readLinks(saved.links),
  }
  if (!isRecord(v1) || v1.version !== 1) return defaults
  const selected = repoNames(v1.selected)
  return {
    ...defaults,
    board: selected.length ? { base: 'none', except: selected } : defaults.board,
    colors: Object.fromEntries(Object.entries(readColors(v1.colors)).filter(([, color]) => !v1Palette.includes(color))),
    boardRepo: typeof v1.filter === 'string' ? v1.filter : 'all',
  }
}

let stop = () => {}
export function loadPreferences(accountId: number) {
  stop()
  const key = `github-kanban:v2:preferences:${accountId}`
  preferences.set({ ...parsePreferences(readJSON(key), readJSON(`github-kanban:v1:preferences:${accountId}`)), error: '' })
  let saved = ''
  stop = preferences.subscribe(() => {
    const { error, ...values } = preferences.get()
    const text = JSON.stringify(values)
    if (text === saved) return
    saved = text
    try { writeStorage(key, text); if (error) preferences.set({ error: '' }) } catch (cause) { preferences.set({ error: (cause as Error).message }) }
  })
}
