import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readSnapshot, writeSnapshot } from './cache'
import { emptyData } from './data'
import { includes, loadPreferences, parsePreferences, preferences, toggleRepo } from './preferences'
import { connect, disconnect, followOtherTabs, restoreSession, session } from './session'

const tokenKey = 'github-kanban:v1:token'
const viewer = () => new Response(JSON.stringify({ data: { viewer: { databaseId: 42, login: 'tester', avatarUrl: '' } } }))
beforeEach(() => { session.set({ account: null, remembered: false, message: '' }); vi.stubGlobal('fetch', vi.fn(async () => viewer())) })
afterEach(() => vi.unstubAllGlobals())

it('guarda o token só na memória por padrão', async () => {
  await connect('github_pat_test', false)
  expect(session.get().account?.id).toBe(42); expect(localStorage.getItem(tokenKey)).toBeNull()
})
it('salva com consentimento e apaga token e dados ao desconectar', async () => {
  await connect('github_pat_test', true); expect(localStorage.getItem(tokenKey)).toBe('github_pat_test')
  await writeSnapshot(42, emptyData); disconnect()
  expect(localStorage.length).toBe(0); await vi.waitFor(async () => expect(await readSnapshot(42)).toBeUndefined())
})
it('recusa tokens clássicos e não salva um token inválido', async () => {
  await expect(connect('ghp_invalid', true)).rejects.toThrow('fine-grained')
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })))
  await expect(connect('github_pat_invalid', true)).rejects.toThrow('inválido'); expect(localStorage.length).toBe(0)
})
it('abre a última conta sem esperar a rede e a encerra se o token foi revogado', async () => {
  await connect('github_pat_test', true); session.set({ account: null, remembered: false })
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })))
  const checking = restoreSession(); expect(session.get().account?.login).toBe('tester')
  await checking; expect(session.get().account).toBeNull(); expect(localStorage.getItem(tokenKey)).toBeNull()
})
it('fica conectado quando só falta rede', async () => {
  await connect('github_pat_test', true); vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
  await restoreSession(); expect(session.get().account?.id).toBe(42); expect(localStorage.getItem(tokenKey)).toBe('github_pat_test')
})
it('só a última tentativa de conexão vale, em qualquer ordem de resposta', async () => {
  localStorage.setItem(tokenKey, 'github_pat_old')
  let answerOld!: (response: Response) => void
  vi.stubGlobal('fetch', vi.fn((_, init: RequestInit) => (init.headers as Record<string, string>).Authorization!.endsWith('old') ? new Promise<Response>(resolve => { answerOld = resolve }) : Promise.resolve(viewer())))
  const restoring = restoreSession(); await connect('github_pat_new', false)
  answerOld(new Response(JSON.stringify({ data: { viewer: { databaseId: 7, login: 'old', avatarUrl: '' } } }))); await restoring
  expect(session.get().account?.id).toBe(42)
})
it('não deixa o token salvo quando o resto não coube no navegador', async () => {
  const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) { if (key.includes('account')) throw new Error('quota'); Object.defineProperty(this, key, { value, configurable: true, enumerable: true, writable: true }) })
  await expect(connect('github_pat_test', true)).rejects.toThrow('salvar'); setItem.mockRestore()
  expect(localStorage.getItem(tokenKey)).toBeNull(); expect(session.get().account).toBeNull()
})
it('desconectar em outra aba encerra esta', async () => {
  await connect('github_pat_test', true); const stop = followOtherTabs()
  localStorage.clear(); window.dispatchEvent(new StorageEvent('storage', { key: tokenKey, newValue: null }))
  expect(session.get().account).toBeNull(); stop()
})
it.each([200, 401])('uma restauração em andamento respeita a saída feita em outra aba (resposta %i)', async status => {
  localStorage.setItem(tokenKey, 'github_pat_old')
  let answer!: (response: Response) => void; vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { answer = resolve })))
  const restoring = restoreSession(); localStorage.removeItem(tokenKey)
  answer(status === 200 ? viewer() : new Response('{}', { status })); await restoring
  expect(session.get().account).toBeNull(); expect(localStorage.length).toBe(0)
})
it('migra a seleção e as cores escolhidas da versão anterior', () => {
  const prefs = parsePreferences(null, { version: 1, selected: ['a/b', 'inválido'], colors: { 'a/b': '#123456', 'a/c': '#3fb950' }, filter: 'a/b' })
  expect(prefs).toMatchObject({ board: { base: 'none', except: ['a/b'] }, colors: { 'a/b': '#123456' }, boardRepo: 'a/b', pulls: null })
  expect(prefs.colors).not.toHaveProperty('a/c')
})
it('tolera preferências corrompidas', () => { localStorage.setItem('github-kanban:v2:preferences:42', '{'); loadPreferences(42); expect(preferences.get().issues).toEqual({ base: 'all', except: [] }) })
it('os PRs seguem as issues até terem uma seleção própria', () => {
  loadPreferences(42); toggleRepo('issues', 'a/b')
  expect(preferences.get().pulls).toBeNull(); expect(includes(preferences.get().issues, 'a/b')).toBe(false); expect(includes(preferences.get().issues, 'a/novo')).toBe(true)
  loadPreferences(42); expect(preferences.get().issues.except).toEqual(['a/b'])
  loadPreferences(43); expect(preferences.get().issues.except).toEqual([])
})
