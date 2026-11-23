import { ref } from 'vue'
import { request, setToken, GitHubError } from '../services/github'
export const account = ref<{ id: number; login: string } | null>(null)
export const authMessage = ref('')
const key = 'github-kanban:v1:token'
export function readStorage(key: string) { try { return localStorage.getItem(key) } catch { return null } }
export function writeStorage(key: string, value: string | null) { try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value) } catch { throw new Error('Não foi possível salvar no navegador. Verifique as permissões de armazenamento.') } }
export async function connect(pat: string, remember: boolean) {
  if (!/^github_pat_[A-Za-z0-9_]+$/.test(pat)) throw new Error('Informe um PAT fine-grained que comece com github_pat_.')
  setToken(pat)
  try { const user = await request<{ id: number; login: string }>('/user'); writeStorage(key, remember ? pat : null); account.value = user; authMessage.value = '' }
  catch (error) { setToken(''); account.value = null; throw error }
}
export function disconnect() { setToken(''); account.value = null; writeStorage(key, null) }
let restore: Promise<void> | undefined
export function restoreSession() { return restore ??= (async () => { const pat = readStorage(key); if (pat) try { await connect(pat, true) } catch (error) { authMessage.value = error instanceof GitHubError ? error.message : 'Não foi possível restaurar a conexão. Insira o token novamente.' } })() }
