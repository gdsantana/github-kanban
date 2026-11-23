<script setup lang="ts">
import { ref } from 'vue'
import Popover from 'primevue/popover'
import AppIcon from './AppIcon.vue'
import { columns, titles, workflow, resolveStatus, type Issue, type Status } from '../domain/kanban'
const props = defineProps<{ issue: Issue; color: string; disabled: boolean }>()
const emit = defineEmits<{ move: [issue: Issue, status: Status]; close: [issue: Issue] }>()
const movePopover = ref<InstanceType<typeof Popover> | null>(null)
function move(status: Status) {
  movePopover.value?.hide()
  emit('move', props.issue, status)
}
</script>
<template>
  <article class="issue-card" :style="{ '--repo-color': color }">
    <div class="card-meta">
      <span class="repo-name"><span class="dot"></span>{{ issue.repo }}</span>
      <a class="issue-reference" :href="issue.url" target="_blank" rel="noopener noreferrer" :aria-label="`Abrir issue ${issue.repo} número ${issue.number} no GitHub`">#{{ issue.number }}<AppIcon name="external" /></a>
    </div>
    <h3><a :href="issue.url" target="_blank" rel="noopener noreferrer">{{ issue.title }}</a></h3>
    <div v-if="issue.labels.some(l => !workflow.includes(l)) || issue.labels.filter(l => workflow.includes(l)).length > 1" class="tags">
      <span v-for="label in issue.labels.filter(l => !workflow.includes(l))" :key="label" class="tag">{{ label }}</span>
      <span v-if="issue.labels.filter(l => workflow.includes(l)).length > 1" class="tag warning">Labels conflitantes</span>
    </div>
    <div v-if="issue.prs.length" class="prs">
      <a v-for="pr in issue.prs" :key="pr.url" :href="pr.url" target="_blank" rel="noopener noreferrer"><AppIcon name="pull-request" /><span>#{{ pr.number }} · {{ pr.isDraft ? 'Draft · ' : '' }}{{ pr.mergedAt ? 'Mergeado' : pr.state === 'OPEN' ? 'Aberto' : 'Fechado' }}</span></a>
    </div>
    <div class="card-actions">
      <button type="button" class="card-icon-button" :disabled="disabled" :aria-label="`Mover issue ${issue.number} para outra coluna`" title="Mover para outra coluna" aria-haspopup="dialog" @click="movePopover?.toggle($event)">
        <AppIcon name="move" />
      </button>
      <Popover ref="movePopover" class="issue-move-popover" aria-label="Mover issue para outra coluna">
        <div class="issue-move-options">
          <span class="move-options-title">Mover para</span>
          <button v-for="col in columns.filter(c => c !== resolveStatus(issue))" :key="col" type="button" :disabled="disabled" @click="move(col)">{{ titles[col] }}</button>
        </div>
      </Popover>
      <button v-if="issue.state === 'OPEN'" type="button" class="card-icon-button close-issue-button" :disabled="disabled" :aria-label="`Fechar issue ${issue.number}`" title="Fechar issue" @click="emit('close', issue)"><AppIcon name="close-issue" /></button>
    </div>
  </article>
</template>
