<script setup lang="ts">
import { computed } from 'vue'
import { VueDraggable, type DraggableEvent } from 'vue-draggable-plus'
import IssueCard from './IssueCard.vue'
import { titles, type Issue, type Status } from '../domain/kanban'
const props = defineProps<{ status: Status; issues: Issue[]; colors: Record<string, string>; disabled: boolean }>()
const descriptions: Record<Status, string> = { backlog: 'Ainda não iniciado', ready: 'Pronto para começar', 'in-progress': 'Trabalho em andamento', 'in-review': 'PR vinculado em revisão', done: 'Issue fechada com PR mergeado' }
const emit = defineEmits<{ move: [issue: Issue, status: Status]; close: [issue: Issue] }>()
// Sortable is used only as an input: GitHub-confirmed data controls the rendered cards.
const list = computed(() => [...props.issues])
function dropped(event: DraggableEvent<Issue>) { const issue = event.data as Issue | undefined; if (issue) emit('move', issue, props.status) }
</script>
<template><section class="column" :aria-label="titles[status]"><header><h2><span class="status-dot" :class="status"></span>{{ titles[status] }}</h2><span class="count">{{ issues.length }}</span></header><p class="column-description">{{ descriptions[status] }}</p><p v-if="!issues.length" class="column-empty">Nenhuma issue nesta etapa</p><VueDraggable :model-value="list" :group="{ name: 'issues', pull: true, put: true }" :sort="false" :disabled="disabled" :animation="0" :delay="160" :delay-on-touch-only="true" :touch-start-threshold="8" filter="button, a, select, input" :prevent-on-filter="false" chosen-class="issue-drag-chosen" ghost-class="issue-drag-placeholder" class="dropzone" @add="dropped"><IssueCard v-for="issue in issues" :key="issue.id" :issue="issue" :color="colors[issue.repo] || '#3fb950'" :disabled="disabled" @move="(i, s) => emit('move', i, s)" @close="i => emit('close', i)" /></VueDraggable></section></template>
