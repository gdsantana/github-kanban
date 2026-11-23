import { createApp } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'
import PrimeVue from 'primevue/config'
import App from './App.vue'
import HomePage from './pages/HomePage.vue'
import KanbanPage from './pages/KanbanPage.vue'
import { account, restoreSession } from './stores/session'
import '@fontsource/geist/400.css'
import '@fontsource/geist/500.css'
import '@fontsource/geist/600.css'
import './style.css'
import './projects.css'
const router = createRouter({ history: createWebHashHistory(), routes: [{ path: '/', component: HomePage }, { path: '/kanban', component: KanbanPage }, { path: '/:pathMatch(.*)*', redirect: '/' }] })
router.beforeEach(async to => { await restoreSession(); if (to.path === '/kanban' && !account.value) return '/'; if (to.path === '/' && account.value) return '/kanban' })
createApp(App).use(PrimeVue, { unstyled: true }).use(router).mount('#app')
