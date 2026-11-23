<script setup lang="ts">
import TokenForm from '../components/TokenForm.vue'
</script>

<template>
  <div class="home landing">
    <header class="home-nav">
      <a class="brand" href="#/" aria-current="page"><span class="mark">▥</span> GitHub Kanban</a>
      <a href="#conectar">Abrir meu quadro <span aria-hidden="true">↗</span></a>
    </header>
    <main id="main">
      <section class="hero">
        <div class="hero-copy">
          <div class="eyebrow"><span class="dot"></span> SEU TRABALHO EM PERSPECTIVA</div>
          <h1>Suas issues.<br>Um quadro para tudo.</h1>
          <p class="lead">Acompanhe issues de vários repositórios GitHub em um só lugar e veja com clareza o que precisa acontecer agora.</p>
          <a class="landing-cta" href="#conectar">Conectar meu GitHub <span aria-hidden="true">↗</span></a>
          <p class="hero-note">Direto no navegador · Sem servidor · Sem acesso ao código</p>
          <div class="mini-board" aria-label="Prévia ilustrativa de um quadro Kanban">
            <div><span>● &nbsp; Backlog · 2</span><i>Planejar a próxima entrega</i><i>Revisar acessibilidade</i></div>
            <div><span>● &nbsp; Em andamento · 1</span><i class="sample">Conectar as ideias</i></div>
            <div><span>● &nbsp; Concluído · 1</span><i>✓ Primeiro passo entregue</i></div>
          </div>
          <p class="preview-label">UMA PRÉVIA DO SEU FLUXO</p>
        </div>
        <div id="conectar"><TokenForm /></div>
      </section>
      <section class="landing-intro">
        <span class="eyebrow">MENOS ABAS, MAIS CONTEXTO</span>
        <h2>O trabalho está espalhado.<br> A visão não precisa estar.</h2>
        <p>Reúna o que importa em um quadro que acompanha o estado das suas issues no GitHub.</p>
      </section>
      <section class="explain" aria-label="Benefícios">
        <article><span class="step">01 / VISIBILIDADE</span><h2>Veja o conjunto</h2><p>Reúna issues de repositórios diferentes e encontre o próximo passo sem alternar entre abas.</p></article>
        <article><span class="step">02 / ORGANIZAÇÃO</span><h2>Organize seu fluxo</h2><p>Mova cards pelas etapas de trabalho e use cores e filtros para encontrar o que precisa.</p></article>
        <article><span class="step">03 / CONTEXTO</span><h2>Confie no GitHub</h2><p>Pull requests vinculados ajudam a identificar o que está em revisão e o que foi concluído.</p></article>
      </section>
      <section class="landing-steps">
        <div><span class="eyebrow">COMO FUNCIONA</span><h2>Do GitHub ao quadro<br>em três passos.</h2></div>
        <ol><li><strong>Crie seu token</strong><p>Escolha os repositórios e conceda apenas as permissões necessárias.</p></li><li><strong>Conecte sua conta</strong><p>Insira o token e escolha onde mantê lo neste navegador.</p></li><li><strong>Organize suas issues</strong><p>Selecione repositórios e acompanhe o trabalho no quadro.</p></li></ol>
      </section>
      <section class="security">
        <span class="eyebrow">PERGUNTAS FREQUENTES</span><h2>Clareza também<br>no acesso.</h2>
        <details><summary>Onde meu token fica armazenado?</summary><p>Por padrão, apenas na memória da sessão. Você também pode optar por salvá lo no navegador, assumindo os riscos indicados na conexão.</p></details>
        <details><summary>Quais permissões são necessárias?</summary><p>Metadata: Read, Issues: Read and write e Pull requests: Read. Issues: write permite editar qualquer issue autorizada, não apenas mover cards.</p></details>
        <details><summary>O aplicativo acessa meu código?</summary><p>Não é necessário conceder acesso a Contents, Administration, Actions ou Workflows.</p></details>
        <details><summary>Como as labels funcionam?</summary><p>Crie status:backlog, status:ready e status:in-progress em cada repositório. Issues abertas sem essas labels entram em Backlog. Outras labels são preservadas.</p></details>
        <details><summary>O quadro sincroniza automaticamente?</summary><p>Não. A sincronização é manual e o GitHub aplica limites de API. Repositórios grandes podem demorar.</p></details>
        <details><summary>Como os pull requests afetam o quadro?</summary><p>PRs oficialmente vinculados definem a revisão e a conclusão. O aplicativo não cria commits nem faz merge.</p></details>
      </section>
      <section class="landing-final"><h2>Seu próximo passo<br>está mais claro.</h2><p>Conecte sua conta e reúna suas issues em um só lugar.</p><a class="landing-cta" href="#conectar">Conectar meu GitHub <span aria-hidden="true">↗</span></a></section>
    </main>
    <footer>GitHub Kanban · Projeto independente do GitHub · Seus dados ficam entre este navegador e a API oficial.</footer>
  </div>
</template>
