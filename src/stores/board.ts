import { computed, ref } from 'vue'
import { loadIssues, linkedPRs, paginate, request, GitHubError, type Repository } from '../services/github'
import { resolveStatus, transitionError, workflowLabels, workflow, type Issue, type Status } from '../domain/kanban'
import { account, disconnect, authMessage } from './session'
import { usePreferences, palette } from './preferences'
export function useBoard() {
  const { prefs, storageError, reset } = usePreferences(account.value!.id)
  const repos = ref<Repository[]>([]), issues = ref<Issue[]>([]), errors = ref<Record<string, string>>({}), missing = ref<Record<string, string[]>>({}), busy = ref(false), message = ref(''), mutating = ref(false)
  const visible = computed(() => issues.value.filter(i => prefs.selected.includes(i.repo) && (prefs.filter === 'all' || prefs.filter === i.repo)))
  function handleError(error: unknown) { if (error instanceof GitHubError && error.status === 401) { authMessage.value = error.message; disconnect(); issues.value = []; repos.value = [] } return (error as Error).message }
  async function init() { busy.value = true; try { repos.value = await paginate<Repository>('/user/repos?sort=updated'); repos.value.forEach((r, index) => { prefs.colors[r.full_name] ??= palette[index % palette.length]! }); if (!prefs.selected.includes(prefs.filter)) prefs.filter = 'all' } catch (e) { message.value = handleError(e) } finally { busy.value = false } await refresh() }
  async function refresh() {
    if (busy.value || mutating.value || !account.value) return
    busy.value = true; message.value = ''; errors.value = {}; issues.value = []
    for (const repo of prefs.selected) { try { const labels = await paginate<{ name: string }>(`/repos/${repo}/labels`); missing.value[repo] = workflow.filter(label => !labels.some(l => l.name === label)); const loaded = await loadIssues(repo); if (!account.value) break; issues.value.push(...loaded) } catch (e) { errors.value[repo] = handleError(e); if (!account.value) break } }
    busy.value = false
  }
  async function move(issue: Issue, target: Status, confirmed = false) {
    if (busy.value || mutating.value) return
    const error = transitionError(issue, target); if (error) { message.value = error; return }
    if (resolveStatus(issue) === 'done' && !confirmed) return 'confirm'
    if (missing.value[issue.repo]?.includes(`status:${target}`)) { message.value = `Crie a label status:${target} no GitHub antes de mover.`; return }
    mutating.value = true; message.value = ''
    try {
      const current = await request<{ labels: { name: string }[]; state: string }>(`/repos/${issue.repo}/issues/${issue.number}`)
      const fresh: Issue = { ...issue, labels: current.labels.map(l => l.name), state: current.state === 'closed' ? 'CLOSED' : 'OPEN', prs: await linkedPRs(issue.repo, issue.number) }
      const reason = transitionError(fresh, target); if (reason) throw new Error(reason)
      if (fresh.state === 'CLOSED' && !confirmed) return 'confirm'
      await request(`/repos/${issue.repo}/issues/${issue.number}`, { method: 'PATCH', body: JSON.stringify({ state: 'open', labels: workflowLabels(fresh.labels, target) }) })
    } catch (e) { message.value = handleError(e) } finally { mutating.value = false }
    const feedback = message.value; await refresh(); message.value = feedback
  }
  async function close(issue: Issue) { mutating.value = true; try { await request(`/repos/${issue.repo}/issues/${issue.number}`, { method: 'PATCH', body: JSON.stringify({ state: 'closed' }) }) } catch (e) { message.value = handleError(e) } finally { mutating.value = false }; const feedback = message.value; await refresh(); message.value = feedback }
  async function create(repo: string, title: string, body: string) { mutating.value = true; try { await request(`/repos/${repo}/issues`, { method: 'POST', body: JSON.stringify({ title, body }) }); return true } catch (e) { message.value = handleError(e); return false } finally { mutating.value = false } }
  return { prefs, storageError, reset, repos, issues, errors, missing, busy, message, mutating, visible, init, refresh, move, close, create }
}
