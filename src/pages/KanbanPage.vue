<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Button from 'primevue/button'
import { focusDialog as vFocusDialog } from '../components/focusDialog'
import AppIcon from '../components/AppIcon.vue'
import BoardColumn from '../components/BoardColumn.vue'
import IssueCard from '../components/IssueCard.vue'
import { useBoard } from '../stores/board'
import { account, disconnect } from '../stores/session'
import { columns, resolveStatus, type Issue, type Status } from '../domain/kanban'
const board = useBoard()
const { prefs, storageError, repos, errors, missing, busy, message, mutating, visible } = board
const router = useRouter(), settings = ref(false), creating = ref(false)
const newRepo = ref(prefs.selected[0] || ''), title = ref(''), body = ref('')
const pending = ref<{ issue: Issue; status: Status } | null>(null)
const exceptions = computed(() => visible.value.filter(i => resolveStatus(i) === 'exception'))
const groups = computed(() => Object.fromEntries(columns.map(c => [c, visible.value.filter(i => resolveStatus(i) === c)])))
onMounted(board.init)
watch(account, value => { if (!value) router.replace('/') })
function logout() { board.issues.value = []; disconnect(); router.replace('/') }
async function move(issue: Issue, status: Status) { if (await board.move(issue, status) === 'confirm') pending.value = { issue, status } }
async function confirmMove() { const action = pending.value; pending.value = null; if (action) await board.move(action.issue, action.status, true) }
async function create() { if (await board.create(newRepo.value, title.value.trim(), body.value)) { creating.value = false; title.value = ''; body.value = ''; await board.refresh() } }
async function applySettings() { settings.value = false; if (!prefs.selected.includes(prefs.filter)) prefs.filter = 'all'; await board.refresh() }
</script>
<template><div class="workspace project-workspace"><main id="main" class="board-main">
<header class="project-header">
  <a class="brand" href="#/kanban"><AppIcon name="board" /><span>GitHub Kanban</span></a>
  <span class="project-breadcrumb"><span class="muted">/</span> @{{ account?.login }} <span class="muted">/</span> Projetos</span>
  <button class="project-icon-button" title="Desconectar e apagar token" aria-label="Desconectar e apagar token" @click="logout"><AppIcon name="logout" /></button>
</header>
<section class="project-titlebar">
  <h1>Meu quadro</h1>
  <div class="toolbar">
    <Button class="project-icon-button" :disabled="busy || mutating" :title="busy ? 'Sincronizando…' : 'Sincronizar'" :aria-label="busy ? 'Sincronizando…' : 'Sincronizar'" @click="board.refresh"><template #icon><AppIcon name="refresh" /></template></Button>
    <Button class="project-icon-button" title="Repositórios e cores" aria-label="Repositórios e cores" :disabled="busy || mutating" @click="settings = true"><template #icon><AppIcon name="repositories" /></template></Button>
    <Button label="Nova issue" :disabled="busy || mutating || !prefs.selected.length" @click="newRepo = prefs.selected[0] || ''; creating = true"><template #icon><AppIcon name="plus" /></template></Button>
  </div>
</section>
<nav class="project-views" aria-label="Visualização do projeto"><span class="project-view" aria-current="page"><AppIcon name="board" />Quadro<span class="count">{{ visible.length }}</span></span><span class="project-view-description">Issues de {{ prefs.selected.length }} repositórios</span></nav>
<div class="board-summary">
  <label class="project-filter" for="repo-filter"><AppIcon name="repositories" /><select id="repo-filter" v-model="prefs.filter" aria-label="Filtrar por repositório"><option value="all">Todos os repositórios</option><option v-for="repo in prefs.selected" :key="repo" :value="repo">{{ repo }}</option></select></label>
  <Button label="Repositórios e cores" :disabled="busy || mutating" @click="settings = true" />
</div>
<p v-if="message || storageError.message" class="notice" role="alert">{{ message || storageError.message }}</p><div v-for="(error, repo) in errors" :key="repo" class="error" role="alert"><strong>{{ repo }}</strong>: {{ error }}</div><template v-for="(labels, repo) in missing" :key="repo"><p v-if="labels.length && prefs.selected.includes(String(repo))" class="notice">{{ repo }}: crie {{ labels.join(', ') }}. <a :href="`https://github.com/${repo}/labels`" target="_blank" rel="noopener noreferrer">Abrir labels <AppIcon name="external" /></a></p></template><div v-if="busy" class="loading" role="status">Carregando issues e verificando PRs vinculados…<div class="skeleton"></div></div><section v-if="!prefs.selected.length && !busy" class="empty-state"><AppIcon class="empty-icon" name="repositories" /><h2>Seu quadro começa com um repositório</h2><p>Selecione os repositórios que deseja acompanhar juntos.</p><Button label="Selecionar repositórios" class="primary" @click="settings = true" /></section><div v-else class="board"><BoardColumn v-for="column in columns" :key="column" :status="column" :issues="groups[column] || []" :colors="prefs.colors" :disabled="busy || mutating" @move="move" @close="board.close" /></div><section v-if="exceptions.length" class="exceptions"><h2>Atenção · {{ exceptions.length }} issues fechadas sem PR mergeado identificado</h2><p>Essas issues não são consideradas Done. Revise no GitHub ou reabra para continuar o trabalho.</p><div class="exception-list"><IssueCard v-for="issue in exceptions" :key="issue.id" :issue="issue" :color="prefs.colors[issue.repo] || '#3fb950'" :disabled="busy || mutating" @move="move" @close="board.close" /></div></section><footer>Arraste entre etapas ou use “Mover para”. In Review e Done refletem o estado real dos PRs.</footer></main>
<div v-if="settings" class="modal-backdrop" @click.self="applySettings"><section v-focus-dialog="applySettings" role="dialog" aria-modal="true" aria-labelledby="repos-title" class="modal"><h2 id="repos-title">Repositórios e cores</h2><p>Selecionar inclui dados no quadro. O filtro altera apenas a visualização.</p><div class="repo-options"><label v-for="repo in repos" :key="repo.id" class="repo-option"><input v-model="prefs.selected" type="checkbox" :value="repo.full_name"><span>{{ repo.full_name }}</span><input v-model="prefs.colors[repo.full_name]" type="color" :aria-label="`Cor de ${repo.full_name}`"></label><p v-if="!repos.length">Nenhum repositório disponível. Verifique o acesso do PAT e tente sincronizar.</p></div><div class="toolbar"><Button label="Apagar preferências" @click="board.reset" /><Button class="primary" label="Aplicar e sincronizar" @click="applySettings" /></div></section></div>
<div v-if="creating" class="modal-backdrop"><form v-focus-dialog="() => { if (!mutating) creating = false }" class="modal" role="dialog" aria-modal="true" aria-labelledby="create-title" @submit.prevent="create"><h2 id="create-title">Nova issue</h2><label for="new-repo">Repositório</label><select id="new-repo" v-model="newRepo" required><option v-for="repo in prefs.selected" :key="repo">{{ repo }}</option></select><label for="issue-title">Título</label><input id="issue-title" v-model="title" required maxlength="256"><label for="issue-body">Descrição</label><textarea id="issue-body" v-model="body" rows="5"></textarea><p v-if="message" class="error" role="alert">{{ message }}</p><div class="toolbar"><Button label="Cancelar" :disabled="mutating" @click="creating = false" /><Button type="submit" class="primary" :label="mutating ? 'Criando…' : 'Criar issue'" :disabled="mutating || !title.trim()" /></div></form></div>
<div v-if="pending" class="modal-backdrop"><section v-focus-dialog="() => pending = null" class="modal" role="alertdialog" aria-modal="true" aria-labelledby="reopen-title"><h2 id="reopen-title">Reabrir a issue?</h2><p>A issue #{{ pending.issue.number }} será reaberta e receberá a label da etapa escolhida. O merge anterior permanece no histórico e não será desfeito.</p><div class="toolbar"><Button label="Cancelar" @click="pending = null" /><Button class="primary" label="Reabrir e mover" @click="confirmMove" /></div></section></div></div></template>
