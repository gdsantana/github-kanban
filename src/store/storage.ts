/** The code of the agents bridge, which ends with the session. */
export const bridgeTokenKey = 'github-kanban:v2:bridge-token'
export function readStorage(key: string) { try { return localStorage.getItem(key) } catch { return null } }
export function readJSON(key: string): unknown { try { return JSON.parse(readStorage(key) ?? 'null') } catch { return null } }
export function writeStorage(key: string, value: string | null) {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value) }
  catch { throw new Error('Não foi possível salvar no navegador. Verifique as permissões de armazenamento.') }
}
