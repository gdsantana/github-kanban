# GitHub Kanban — Handoff de implementação

> **Histórico:** especificação da versão 1. A versão 2 trocou a stack (React + Radix Themes), a persistência e as permissões, e passou a fazer merge. O estado atual está no `README.md`.

> **Objetivo:** construir uma aplicação web gratuita, estática e 100% client-side para visualizar e gerenciar issues de vários repositórios GitHub em **um único Kanban**, com cores por repositório, filtros e sincronização direta com o GitHub.
>
> **Público inicial:** uso pessoal; arquitetura simples e apta a ser publicada como projeto open-source.

## 1. Restrições e stack

- **Vue 3 + Vite + TypeScript**, usando a **última versão estável** disponível no início da implementação (não usar alpha, beta ou RC).
- **PrimeVue**, também na **última versão estável** compatível com Vue 3, para os componentes e a interface. Usar **Vue Router** para as rotas.
- Para consultas e cache em memória, preferir **TanStack Query para Vue** (`@tanstack/vue-query`), se trouxer benefício sem complicar a solução.
- Implementar **drag-and-drop** com biblioteca compatível com Vue 3 (por exemplo, `vue-draggable-plus`), incluindo alternativa acessível por menu/botão “Mover para”.
- **Sem backend, SSR, banco de dados, servidor de autenticação ou serviço próprio de sincronização.** O aplicativo faz chamadas HTTPS diretamente para a API do GitHub.
- Compatível com hospedagem estática gratuita (Cloudflare Pages, GitHub Pages ou equivalente). Configurar corretamente o fallback das rotas SPA (ou estratégia hash, caso necessário).
- Instalar e fixar versões estáveis no lockfile; **não** deixar dependências com `latest` em produção.

## 2. Páginas e navegação

### `/` — Landing Page / Home

- Apresentar o produto, como funciona, limitações e orientações de segurança.
- Oferecer formulário para inserir um **Fine-grained Personal Access Token (PAT)**, criado pelo próprio usuário no GitHub.
- Explicar quais permissões configurar e fornecer link para [criação do token](https://github.com/settings/personal-access-tokens/new).
- Exibir duas opções de armazenamento (item 4), com avisos claros e sem opção persistente pré-selecionada.
- Validar o token com requisição autenticada antes de acessar o Kanban.

### `/kanban` — Board principal

- Rota disponível apenas quando houver um token utilizável (em memória ou previamente salvo).
- Com token válido, carregar repositórios, seleções persistidas, issues e PRs vinculados.
- Exibir **um único quadro com issues de múltiplos repositórios**.
- Permitir selecionar os repositórios participantes, definir cores e filtrar por repositório.
- Fornecer ações para atualizar dados, configurar aparência, trocar/remover token e voltar ao GitHub original.

### Redirecionamentos

- Ao abrir `/`, se houver token persistido **válido**, redirecionar automaticamente para `/kanban`.
- Após informar e validar o token, navegar imediatamente para `/kanban`.
- Ao abrir `/kanban` sem token, redirecionar para `/`.
- Se o token salvo estiver expirado, revogado ou inválido, apresentar uma mensagem para substituí-lo/removê-lo; **não** ficar em loop de redirecionamento.
- A opção **somente nesta sessão** usa memória da aplicação; um refresh completo exige reinserir o token. As preferências visuais continuam salvas.

## 3. Autenticação e permissões do GitHub

**Somente PAT fine-grained** (`github_pat_...`). Não implementar OAuth no MVP nem aceitar o token como parâmetro de URL.

Solicitar o mínimo de permissões necessário:

| Permissão do repositório | Nível | Uso |
|---|---|---|
| **Metadata** | Read (normalmente obrigatória) | Identificar/listar repositórios autorizados |
| **Issues** | Read and write | Listar, criar, editar, rotular, fechar e reabrir issues; criar labels se futuramente necessário |
| **Pull requests** | Read | Verificar PRs e seus estados (aberto, fechado, mergeado) |
| **Contents** | **Nenhuma** | Proibir acesso a alteração de código/commits |
| **Administration / Actions / Workflows** | **Nenhuma** | Fora do escopo |

**Recomendações para a criação do PAT:**

1. Selecionar **apenas os repositórios necessários** em “Repository access”.
2. Configurar **prazo de expiração** e renovar quando necessário.
3. Não pedir permissões de escrita em PRs ou conteúdo do repositório para a primeira versão.
4. Informar que `Issues: write` é uma permissão ampla para issues — a API não oferece permissão apenas para mover cards.
5. Respeitar limitações de tokens em repositórios de organizações (pode haver necessidade de aprovação/políticas da organização).

O token é enviado **somente à API oficial do GitHub** (`https://api.github.com`) via header `Authorization: Bearer ...`. Nunca enviar tokens a analytics, logs, serviços de terceiros ou a um servidor da aplicação.

## 4. Persistência no navegador e avisos de segurança

O usuário deve escolher **explicitamente** entre:

| Opção | Implementação | Comportamento | Aviso obrigatório |
|---|---|---|---|
| **Temporária (padrão)** | Estado **em memória** | Requer token novamente após atualizar/fechar a página | Menor exposição persistente; não permanece após reload |
| **Lembrar neste navegador** | `localStorage` | Mantém acesso após reload e ao reabrir o navegador, até remoção/expiração | Um XSS, script/dependência comprometida ou acesso ao perfil do navegador pode expor o PAT |

Regras adicionais:

- Na Home, explicar que **o token é uma credencial sensível**, mesmo num dispositivo pessoal. Nunca afirmar que `localStorage` é seguro contra scripts maliciosos.
- Nunca salvar o token persistentemente sem consentimento. Não criptografar com chave fixa embutida no frontend fingindo proteção.
- Implementar **“Desconectar e apagar token”**: limpar token persistido, memória e cache autenticado. Preferências visuais podem ser mantidas por padrão, com opção de apagá-las separadamente.
- Não salvar token em parâmetros de rota, `console.log`, mensagens de erro, telemetria ou repositório de código.
- Aplicar HTTPS em produção, CSP restritiva, dependências auditadas e renderização segura de texto/Markdown de issues (sanitização contra XSS).
- Dados privados de issues/PRs: **não persistir conteúdo dessas respostas no `localStorage` por padrão**; usar cache em memória. O `localStorage` é para preferências e PAT apenas quando o usuário escolher.

### Preferências que DEVEM persistir no `localStorage`

- Repositórios selecionados (usar IDs ou `owner/name`, não apenas o nome curto).
- Cor configurada para cada repositório e mapeamento automático inicial de cores.
- Último filtro de repositório usado (`Todos` ou repositório específico).
- Preferências adicionais de UI que não sejam segredos (se implementadas).
- Persistência separada por usuário/conta quando possível, para não misturar configurações entre PATs de contas distintas.
- Versionar o schema das preferências, tratar JSON inválido e aplicar defaults sem quebrar a tela.

Sugestão de chaves: `github-kanban:v1:preferences:<account-id>` e `github-kanban:v1:token` (esta última **somente com opt-in**).

## 5. Repositórios e carregamento de dados

- Depois de validar o PAT, listar somente os repositórios aos quais o token dá acesso.
- Permitir escolher **quais repositórios entram no quadro**; os selecionados aparecem juntos.
- Na primeira utilização, oferecer seleção de repositórios; nas seguintes, restaurar automaticamente a seleção salva.
- Buscar issues abertas e fechadas e informações de PRs vinculados, respeitando paginação e rate limits.
- **A API REST lista PRs no endpoint de issues**; excluir itens que tenham o campo `pull_request` para evitar cards duplicados.
- Resolver o vínculo PR ↔ issue usando referências oficiais do GitHub: preferir campos de associação do GraphQL, como `closingIssuesReferences` / `closedByPullRequestsReferences`, quando disponíveis; alternativamente, usar timeline/cross-references REST, verificando as limitações. **Não assumir** que qualquer menção a `#123` representa um PR que efetivamente fecha a issue.
- Suportar relações entre repositórios quando o GitHub as fornecer. Exemplo recomendado para agentes: `Closes #42` ou `Fixes OWNER/REPO#42`, quando o PR mirar a branch padrão.
- Tratar paginação, erros `401`/`403`/`404`, rede offline, permissões insuficientes, repositórios removidos e limites `rate limit`. Mostrar erro por repositório sem derrubar o board inteiro.
- Usar cache e revalidação sob demanda; após qualquer mutação, invalidar/refazer os dados afetados. **GitHub é a fonte única da verdade**.
- Não criar um banco de dados local como segunda fonte de verdade nem usar `localStorage` para armazenar status de issues.

## 6. Labels e regras do Kanban

### Colunas obrigatórias (ordem fixa no MVP)

1. **Backlog**
2. **Ready**
3. **In Progress**
4. **In Review**
5. **Done**

### Labels padronizadas por repositório

- `status:backlog`
- `status:ready`
- `status:in-progress`

O usuário deve criar essas labels em cada repositório que pretende organizar e aplicá-las às issues. O aplicativo pode oferecer atalhos para a página de labels do GitHub e mostrar aviso quando estiverem ausentes. **Não criar labels automaticamente no MVP.**

**Fallback obrigatório:** uma issue aberta **sem nenhuma dessas três labels de workflow** fica em **Backlog**, mesmo que tenha outras labels (por exemplo, `bug`, `feature`, `priority:high`). Não precisa escrever `status:backlog` na issue apenas para exibi-la no fallback.

Para evitar estados conflitantes, cada issue deve ter **no máximo uma label `status:*` de workflow**. Ao mover entre Backlog, Ready e In Progress, remover apenas as outras labels de workflow e aplicar a label correspondente, preservando todas as labels não relacionadas. Se houver conflito preexistente, avisar e resolver de modo determinístico ao próximo movimento.

### Derivação de status a partir de PRs

- **In Review:** issue aberta com PR **aberto e comprovadamente vinculado** à issue, inclusive draft (indicar “Draft” no card).
- **Done:** issue **fechada** e com PR vinculado **mergeado**. O fechamento ocorre normalmente no GitHub após merge na branch padrão, quando o vínculo é válido; não presumir que qualquer merge feche automaticamente a issue.
- **Se a issue for reaberta**, ela deixa de estar em Done mesmo que tenha um PR mergeado no passado. O trabalho reaberto volta a ser classificado pelas labels ou por um novo PR aberto. Isso permite regressão de status sem tentar desfazer um merge histórico.
- **Issue fechada sem PR mergeado identificado:** não chamar de Done automaticamente. Mostrar como **exceção de estado** em aviso/lista de atenção (com link para GitHub), até o vínculo ser encontrado ou a issue ser reaberta. Não ocultar esse caso silenciosamente.
- Se houver múltiplos PRs, priorizar: issue fechada + PR mergeado → Done; issue aberta + qualquer PR aberto → In Review; caso contrário, labels/fallback.

### Pseudocódigo obrigatório

```ts
function resolveStatus(issue: Issue, linkedPRs: PullRequest[]): KanbanStatus | 'exception' {
  const hasMergedPR = linkedPRs.some(pr => pr.mergedAt !== null)
  const hasOpenPR = linkedPRs.some(pr => pr.state === 'OPEN')

  if (issue.state === 'CLOSED') return hasMergedPR ? 'done' : 'exception'
  if (hasOpenPR) return 'in-review'
  if (issue.labels.includes('status:in-progress')) return 'in-progress'
  if (issue.labels.includes('status:ready')) return 'ready'
  return 'backlog' // inclusive sem labels de workflow
}
```

O pseudocódigo define a prioridade lógica; o agente deve adaptar tipos e representar corretamente as labels fornecidas pela API.

## 7. Drag-and-drop: regras e limites

- Permitir arrastar cards **entre colunas com transições suportadas**; manter alternativa acessível via menu.
- **Backlog ↔ Ready ↔ In Progress**: atualizar as labels `status:*` no GitHub (adicionar destino, remover outras labels de workflow, sem apagar labels de bug, prioridade etc.). Confirmar sucesso da API; reverter visualmente e mostrar erro em caso de falha.
- **Para entrar em In Review**: é necessário um PR aberto vinculado. **Não simular esse estado apenas com label.** Se não houver PR, não permitir o drop e mostrar orientação/link para abrir e vincular o PR no GitHub.
- **Para entrar em Done**: é necessário o merge real de um PR vinculado e a issue fechada. **Não simular merge nem executar merge automaticamente** pelo drag-and-drop. Bloquear o drop manual nessa coluna e explicar a condição.
- **Sair de In Review para uma coluna anterior** enquanto houver PR aberto: não basta trocar label, pois a issue continuaria In Review. No MVP, bloquear a transição e orientar o usuário a fechar/desvincular o PR pelo GitHub; após sincronizar, a label passa a controlar o status. Não solicitar `Pull requests: write` apenas para esse caso.
- **Sair de Done para Backlog/Ready/In Progress:** exigir confirmação; **reabrir a issue** no GitHub e aplicar a label de destino. Isso **não reverte o merge** já feito; o PR anterior continua mergeado no histórico. O cálculo de status respeita a issue reaberta. Indicar isso claramente ao usuário.
- Mover um card não deve afetar PRs sem consentimento e não deve nunca criar commits, mudar branches ou editar arquivos.
- Se uma transição não puder ser refletida fielmente no GitHub com as permissões atuais, **não oferecer um movimento “falso” na UI**.

## 8. Interface e filtros

### Kanban

- Todas as issues dos repositórios selecionados aparecem nas **mesmas cinco colunas**.
- Cada repositório possui **cor própria**, aplicada de forma visualmente clara nos cards (faixa lateral, fundo suave ou elemento equivalente); **cores editáveis pelo usuário**.
- O card deve identificar: repositório (`owner/name`), número da issue, título, labels relevantes e link para abrir a issue no GitHub; apresentar indicador de PR quando houver vínculo.
- Interface responsiva; priorizar uso confortável em desktop, mas permitir navegação horizontal ou layout adaptado em telas pequenas.
- Mostrar loading, quadro vazio, erro por repositório e contadores de cards.

### Filtros — MVP

- **Todos os repositórios selecionados** (padrão) ou **um repositório específico**.
- Troca rápida entre as opções sem recarregar a página inteira.
- Salvar o último filtro em `localStorage` e restaurá-lo após refresh/reabertura.
- Arquitetura extensível para filtros posteriores (labels, responsável, prioridade, busca textual, marcados/favoritos), **sem implementá-los no MVP**.
- Diferenciar filtro temporário de **seleção de repositórios incluídos**: selecionar define a fonte de dados do board; filtrar apenas altera a visualização.

## 9. Funcionalidades MVP

- [ ] Landing Page com explicação, formulário PAT, permissões e avisos.
- [ ] Token em memória por padrão ou `localStorage` com opt-in; validação, logout e expiração.
- [ ] Redirecionamento automático para `/kanban` quando existe token salvo e válido.
- [ ] Listagem e seleção de repositórios acessíveis; preferências persistidas.
- [ ] Um único Kanban multirrepositório, com cinco colunas e cores por repositório.
- [ ] Filtro `Todos` / repositório específico, persistido.
- [ ] Leitura de issues + labels + PRs vinculados; fallback para Backlog.
- [ ] Status In Review e Done derivados do estado real dos PRs e das issues.
- [ ] Drag-and-drop de workflow por labels, com feedback e rollback de UI em erro.
- [ ] Reabertura confirmada de issue Done para retornar ao fluxo sem desfazer o merge.
- [ ] Criação e fechamento manual de issues, respeitando os estados reais e as restrições acima.
- [ ] Erros, paginação, rate limit, loading, empty states, testes essenciais e README.

**Fora do MVP:** OAuth, multiusuário com backend, banco de dados, comentários, automação de agentes, integração com GitHub Projects, criação automática de labels, merge/revert/fechamento automático de PRs, filtros avançados e qualquer acesso a código/commits.

## 10. Organização sugerida do código

```text
src/
  app/                 # bootstrap, router, providers
  pages/               # HomePage, KanbanPage
  components/          # cards, colunas, dialogs, token form, filtros
  features/
    auth/               # PAT, sessão, persistência, guardas
    repositories/       # listagem, seleção, cores
    issues/             # domínio de issues e mutações
    pull-requests/      # vínculo e estados de PR
    kanban/             # resolução de status, DnD, filtros
  services/github/      # cliente REST/GraphQL, paginação, erros
  stores/               # estado reativo e preferências de UI
  utils/                # storage seguro, validações, helpers
  types/
```

- Separar **API GitHub**, **regras de domínio** e **UI**. O componente visual não deve decidir diretamente as regras de status.
- Criar funções puras para `resolveStatus`, manipulação de labels de workflow e validação de transições.
- Atualizar caches após mutações e não usar estado visual otimista sem rollback.
- Sempre usar IDs compostos do repositório + issue (`owner/repo#number`) para evitar colisões entre issues `#1` de repositórios diferentes.

## 11. Critérios de aceite / testes mínimos

1. Sem token, `/kanban` redireciona para `/`; com PAT persistente válido, `/` redireciona para `/kanban`.
2. Na opção temporária, refresh exige novo token; na opção persistente, refresh mantém o acesso; logout remove o PAT salvo.
3. Cores, repositórios selecionados e filtro são restaurados após reload, **independentemente da opção de token**.
4. Uma issue aberta sem label de workflow (mesmo com `bug`) aparece em **Backlog**.
5. Arrastar Ready → In Progress altera somente as labels `status:*` esperadas no GitHub, preservando as demais.
6. Issue com PR aberto vinculado aparece em **In Review**; PR mergeado e issue fechada → **Done**.
7. Um PR mencionado casualmente, sem vínculo de fechamento comprovado, **não** deve mudar a coluna.
8. Não é possível arrastar diretamente para Review/Done sem as condições reais; a interface explica o motivo.
9. Reabrir uma issue Done via ação confirmada atualiza seu estado e deixa o PR histórico mergeado intacto.
10. Falhas de API não causam perda de preferências, exposição do PAT nem mudança falsa de status.
11. Issues de repositórios diferentes com o mesmo número não colidem; filtros e cores funcionam corretamente.
12. O build estático funciona em deploy real e mantém as rotas `/` e `/kanban`.

## 12. Orientações ao agente

1. Implementar **primeiro a base, autenticação e leitura**, depois Kanban/cores/filtros; por último, mutações e DnD.
2. Não inventar estados que não existem no GitHub. Se houver limitações de API, permissões ou CORS, **documentar e implementar fallback seguro** em vez de criar backend silenciosamente.
3. Não alterar as regras de labels/PRs, nem acrescentar permissões ao PAT, sem justificar a necessidade.
4. Manter a solução simples, testável e sem infraestrutura própria; otimizar consultas para não esgotar limites da API.
5. Registrar decisões/limitações relevantes no README; não adicionar funcionalidades fora do MVP antes dos critérios de aceite.

## 13. Referências oficiais

- [Vue — Quick Start (Vite)](https://vuejs.org/guide/quick-start.html)
- [PrimeVue — Setup](https://v4.primevue.org/setup/)
- [GitHub — Criar e gerenciar Fine-grained PATs](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)
- [GitHub — Permissões dos tokens para API REST](https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens)
- [GitHub — Linking a pull request to an issue](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue)
- [GitHub — REST CORS](https://docs.github.com/en/rest/using-the-rest-api/using-cors-and-jsonp-to-make-cross-origin-requests)
- [GitHub — GraphQL: issues](https://docs.github.com/en/graphql/reference/issues)
- [GitHub — GraphQL: pull requests](https://docs.github.com/en/graphql/reference/pulls)

---

**Princípio central:** o GitHub armazena o estado real do trabalho; o aplicativo fornece **uma visualização melhor** e operações seguras de issues, sem manter um sistema paralelo de tarefas.
