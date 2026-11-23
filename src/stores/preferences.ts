import { reactive, watch } from 'vue'
import { readStorage, writeStorage } from './session'
export const palette = ['#3fb950', '#ab7df8', '#db6d28', '#4493f8', '#db61a2', '#d29922']
export function usePreferences(id: number) {
  const key = `github-kanban:v1:preferences:${id}`
  let saved: any
  try { saved = JSON.parse(readStorage(key) ?? '{}') } catch { saved = {} }
  if (saved?.version !== 1) saved = {}
  const prefs = reactive<{ version: number; selected: string[]; colors: Record<string, string>; filter: string }>({ version: 1, selected: Array.isArray(saved?.selected) ? saved.selected.filter((v: unknown) => typeof v === 'string' && /^[\w.-]+\/[\w.-]+$/.test(v)) : [], colors: Object.fromEntries(Object.entries(saved?.colors && typeof saved.colors === 'object' ? saved.colors : {}).filter(([, v]) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v))) as Record<string, string>, filter: typeof saved?.filter === 'string' ? saved.filter : 'all' })
  const storageError = reactive({ message: '' })
  watch(prefs, () => { try { writeStorage(key, JSON.stringify(prefs)); storageError.message = '' } catch (error) { storageError.message = (error as Error).message } }, { deep: true })
  return { prefs, storageError, reset: () => { prefs.selected = []; prefs.colors = {}; prefs.filter = 'all' } }
}
