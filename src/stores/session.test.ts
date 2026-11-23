// @vitest-environment jsdom
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { account, connect, disconnect } from './session'
import { usePreferences } from './preferences'
import { nextTick } from 'vue'
beforeEach(() => { localStorage.clear(); account.value = null; vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"id":42,"login":"tester"}'))) })
afterEach(() => vi.unstubAllGlobals())
it('mantém token temporário somente em memória e limpa no logout', async () => { await connect('github_pat_test', false); expect(account.value?.id).toBe(42); expect(localStorage.getItem('github-kanban:v1:token')).toBeNull(); disconnect(); expect(account.value).toBeNull() })
it('persiste apenas com consentimento e apaga no logout', async () => { await connect('github_pat_test', true); expect(localStorage.getItem('github-kanban:v1:token')).toBe('github_pat_test'); disconnect(); expect(localStorage.getItem('github-kanban:v1:token')).toBeNull() })
it('rejeita formato clássico e valida credencial antes de salvar', async () => { await expect(connect('ghp_invalid', true)).rejects.toThrow('fine-grained'); vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 401 }))); await expect(connect('github_pat_invalid', true)).rejects.toThrow('inválido'); expect(account.value).toBeNull(); expect(localStorage.length).toBe(0) })
it('restaura seleção, cores e filtro por conta sem persistir conteúdo', async () => { const { prefs } = usePreferences(42); prefs.selected = ['a/b']; prefs.colors['a/b'] = '#123456'; prefs.filter = 'a/b'; await nextTick(); const restored = usePreferences(42).prefs; expect(restored.selected).toEqual(['a/b']); expect(restored.colors['a/b']).toBe('#123456'); expect(restored.filter).toBe('a/b'); expect(usePreferences(43).prefs.selected).toEqual([]) })
it('tolera JSON inválido e schema desconhecido', () => { localStorage.setItem('github-kanban:v1:preferences:42', '{'); expect(usePreferences(42).prefs.selected).toEqual([]); localStorage.setItem('github-kanban:v1:preferences:42', '{"version":99,"selected":["a/b"]}'); expect(usePreferences(42).prefs.selected).toEqual([]) })
