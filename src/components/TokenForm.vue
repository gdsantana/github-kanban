<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import { connect, authMessage, disconnect } from '../stores/session'
const token = ref(''), remember = ref(false), busy = ref(false), error = ref('')
const router = useRouter()
async function submit() { busy.value = true; error.value = ''; try { await connect(token.value.trim(), remember.value); token.value = ''; await router.push('/kanban') } catch (e) { error.value = (e as Error).message } finally { busy.value = false } }
</script>
<template><form class="connect-panel" @submit.prevent="submit"><span class="eyebrow">SEU ESPAÇO DE TRABALHO</span><h2>Conecte seu GitHub</h2><p>Use um Personal Access Token fine-grained para começar.</p><section class="token-permissions" aria-labelledby="permissions-title">
  <h3 id="permissions-title">Permissões necessárias no token</h3>
  <p>Em Repository permissions, configure:</p>
  <table>
    <caption class="sr-only">Permissões do repositório para o token fine-grained</caption>
    <thead><tr><th scope="col">Permissão</th><th scope="col">Acesso</th></tr></thead>
    <tbody>
      <tr><th scope="row">Metadata</th><td>Read</td></tr>
      <tr><th scope="row">Issues</th><td>Read and write</td></tr>
      <tr><th scope="row">Pull requests</th><td>Read</td></tr>
    </tbody>
  </table>
  <p>Em Repository access, selecione apenas os repositórios que deseja acompanhar. Defina também uma data de expiração.</p>
  <p>Deixe Contents, Administration, Actions e Workflows sem acesso. Issues: Read and write permite criar, editar, fechar e reabrir issues, além de mover cards.</p>
  <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">Criar token fine-grained no GitHub ↗</a>
</section><label for="token">Token de acesso</label><InputText id="token" v-model="token" type="password" autocomplete="off" placeholder="github_pat_…" required :disabled="busy" /><fieldset><legend>Onde manter o token?</legend><label class="choice"><input v-model="remember" type="radio" :value="false"><span>Somente nesta sessão<small>Em memória. Atualizar a página exige conectar novamente.</small></span></label><label class="choice"><input v-model="remember" type="radio" :value="true"><span>Lembrar neste navegador<small>Salva em localStorage. Scripts maliciosos ou acesso ao perfil podem expor o token.</small></span></label></fieldset><p v-if="error || authMessage" class="error" role="alert">{{ error || authMessage }}</p><Button type="submit" :disabled="busy" :label="busy ? 'Validando conexão…' : 'Conectar e abrir quadro →'" class="primary wide" /><Button v-if="authMessage" label="Apagar token salvo" @click="disconnect(); authMessage = ''" /><p class="fine-print">Nenhum acesso a código é necessário. Você pode desconectar e apagar o token a qualquer momento.</p></form></template>
