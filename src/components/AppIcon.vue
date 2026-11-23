<script setup lang="ts">
defineProps<{ name: 'board' | 'repositories' | 'plus' | 'refresh' | 'external' | 'pull-request' | 'logout' | 'move' | 'close-issue' }>()
const paths = {
  board: 'M3 3h18v18H3z M9 3v18 M15 3v18 M5.5 7h1 M11.5 7h1 M17.5 7h1',
  repositories: 'M4 4h6v16H4z M14 4h6v16h-6z M6 8h2 M16 8h2',
  plus: 'M12 5v14 M5 12h14',
  refresh: 'M20 7v5h-5 M4 17v-5h5 M6 7a7 7 0 0 1 12-1l2 3 M4 15l2 3a7 7 0 0 0 12-1',
  external: 'M14 3h7v7 M21 3l-9 9 M10 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',
  'pull-request': 'M6 8v8 M16 16v-5a5 5 0 0 0-5-5 M14 3l-3 3 3 3 M9 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M9 19a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M19 19a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  move: 'M5 12h14 M15 8l4 4-4 4 M9 4H4v16h5',
  'close-issue': 'M21 12a9 9 0 1 1-9-9 M9 11l3 3L22 4',
  logout: 'M9 4H4v16h5 M13 8l4 4-4 4 M8 12h13',
}
</script>
<template><svg class="app-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path :d="paths[name]" /></svg></template>
