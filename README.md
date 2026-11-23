# GitHub Kanban

Aplicação estática Vue 3 + TypeScript + Vite + PrimeVue para visualizar issues de vários repositórios no mesmo quadro. Sem backend, OAuth, banco local ou acesso a código.

## Executar

Requer Node.js 22.12+ ou 24+.

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
```

O build está em `dist/`. Publique essa pasta em um host HTTPS como GitHub Pages ou Cloudflare Pages. `base: './'` permite subdiretórios. Rotas hash (`/#/` e `/#/kanban`) dispensam fallback SPA. Não há variáveis de ambiente ou credenciais no build.

## Interface e licença

PrimeVue está fixado em **4.5.5**, sob licença MIT, sem chave Community ou Commercial. O modo `unstyled` mantém os componentes integrados ao CSS da aplicação.

O tema padrão é escuro, independente da preferência do sistema. As cores semânticas em `src/style.css` usam a paleta [GitHub Primer dark](https://github.com/primer/primitives): canvas `#0d1117`, superfícies `#151b23`, texto `#f0f6fc`, bordas `#3d444d`, azul `#4493f8` e ação verde `#238636`. Controles nativos também usam `color-scheme: dark`. Não há recursos remotos de tema.

Novos repositórios recebem cores dessa paleta. Cores já personalizadas e preferências salvas são preservadas; a cor aparece no marcador e no fundo suave do card, mantendo o texto legível.

## Conectar

Crie um [PAT fine-grained](https://github.com/settings/personal-access-tokens/new), selecione apenas os repositórios desejados e configure:

- Metadata: Read
- Issues: Read and write
- Pull requests: Read
- Contents, Administration, Actions e Workflows: sem acesso

Issues: write concede acesso amplo a issues. Organizações podem exigir aprovação. Configure expiração. Tokens clássicos e parâmetros de URL não são aceitos.

A sessão usa memória por padrão. Atualizar a página exige reinserir o PAT. “Lembrar neste navegador” grava o token em localStorage com consentimento explícito: XSS, dependências comprometidas e acesso ao perfil do navegador podem expô-lo. Desconectar limpa o PAT e o estado autenticado. As preferências são separadas por ID da conta, versionadas e podem ser apagadas em Repositórios e cores.

O token é enviado somente a `https://api.github.com` por Authorization. Não há analytics, fontes remotas, Markdown HTML ou persistência de respostas privadas. A CSP restringe conexões à API oficial. Configure também o header CSP do host se precisar de `frame-ancestors 'none'` (não é suportado por meta). Dependências fixadas no lockfile; execute `npm audit` nas atualizações.

## Workflow

Crie manualmente `status:backlog`, `status:ready` e `status:in-progress` em cada repositório. O aplicativo avisa sobre labels ausentes e não as cria.

- Issue aberta sem workflow: Backlog, inclusive se tiver outras labels.
- Prioridade de labels conflitantes: In Progress, Ready, Backlog. O próximo movimento resolve o conflito.
- Issue aberta com PR aberto oficialmente vinculado: In Review, incluindo draft.
- Issue fechada com PR vinculado mergeado: Done.
- Issue fechada sem merge identificado: lista de atenção, nunca Done silenciosamente.
- Reabertura confirmada aplica workflow sem desfazer o merge histórico.

Movimentos atualizam apenas labels de workflow e, quando necessário, reabrem a issue. Labels comuns são preservadas. Dados atuais são relidos antes da mutação; a UI só muda após confirmação da API. Há alternativa por select “Mover para”. Fechar manualmente uma issue sem merge a coloca na lista de atenção. Criação usa título e descrição em texto simples.

## API, cache e limitações

Listas REST e vínculos GraphQL são paginados. PRs retornados no endpoint REST de issues são excluídos. O vínculo usa exclusivamente [`closedByPullRequestsReferences(includeClosedPrs: true)`](https://docs.github.com/en/graphql/reference/issues), incluindo relações entre repositórios fornecidas pelo GitHub. Menções casuais não são inferidas. Vínculos e labels completos são necessários: em caso de falha, o repositório recebe erro em vez de classificação potencialmente incorreta.

Os dados ficam somente no estado reativo em memória. Filtros não refazem consultas; sincronização e mutações revalidam os repositórios selecionados. TanStack Query foi dispensado porque não há cache compartilhado entre telas. Para limitar rajadas, PRs são consultados sequencialmente por issue. Repositórios grandes podem carregar lentamente e consumir muitas consultas; não há polling automático. Um erro de repositório não impede os demais; 401 encerra a sessão. Rate limits exibem horário de reset quando disponível.

O GitHub não oferece comparação atômica de labels: uma alteração concorrente feita entre leitura e escrita ainda pode ser sobrescrita. Sincronize após alterações externas. Fechamento e vínculos são sempre determinados pelo GitHub, sem merge ou manipulação de PRs.

## Validação

`npm test` cobre resolução de status, conflitos, transições bloqueadas, preservação de labels, paginação, exclusão de PRs, associação oficial, tratamento de rede, consentimento de armazenamento, logout e preferências por conta. `npm run build` inclui checagem TypeScript.

Não foi realizada validação autenticada contra uma conta real nem publicação em hospedagem: isso exige um PAT e repositórios de teste fornecidos pelo usuário. Testes locais de API usam respostas simuladas, sem credenciais reais.
