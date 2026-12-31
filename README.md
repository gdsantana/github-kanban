# GitHub Kanban

Issues, pull requests e Kanban de todos os seus repositórios GitHub em uma página só. Aplicação estática em React + TypeScript + Vite com [Radix Themes](https://www.radix-ui.com/themes). Sem backend: o navegador fala direto com a API do GitHub.

- **Quadro**: cinco colunas, arrastar e soltar ou menu “Mover para”. Soltar em In Review vincula um PR; soltar em Done faz o merge.
- **Issues**: todas as issues dos seus repositórios, abertas ou fechadas, por data ou por projeto.
- **Pull requests**: todos os PRs abertos, com CI, conflitos e revisão. Merge, rascunho, fechar e vincular issue.
- **Projetos**: cada tela tem a sua seleção. Os PRs seguem a das issues até você desligar “Mesmos projetos das issues”.
- **Agentes** (experimental): inicia o Claude Code, o Codex ou o OpenCode em um dos seus computadores para desenvolver uma issue ou revisar um PR. Veja [docs/agentes.md](docs/agentes.md).

Atalhos: `1` `2` `3` `4` trocam de tela, `/` filtra, `n` cria issue, `r` sincroniza.

## Executar

Requer Node.js 22.12+ ou 24+.

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
```

Publique `dist/` em qualquer host HTTPS. `base: './'` e as rotas com hash permitem subdiretórios e dispensam fallback SPA. Não há variáveis de ambiente nem credenciais no build.

O site está na Azion: https://guilherme-santana-guilherme-santana-rhxjxoiq.azion.run. Para publicar uma nova versão, com o Azion CLI conectado à conta:

```sh
azion deploy --local
```

## Conectar

Crie um PAT fine-grained pelo link da página inicial, que já preenche as permissões:

| Permissão | Acesso | Para quê |
|---|---|---|
| Issues | Read and write | Criar, mover, fechar e reabrir issues; criar as labels de status |
| Pull requests | Read and write | Listar, fechar e vincular PRs |
| Contents | Read and write | Fazer merge. Sem ela, todo o resto funciona |
| Commit statuses | Read | Resultado do CI (opcional) |

Contents: write também permite alterar código. O app só a usa para o merge; deixe-a de fora se não for fazer merge por aqui. Um PAT fine-grained cobre um único dono (sua conta ou uma organização).

## Dados neste navegador

- **Só nesta sessão** (padrão): token e dados ficam na memória.
- **Lembrar neste navegador**: o token vai para o localStorage e uma cópia das issues e PRs, inclusive de repositórios privados, para o IndexedDB. É isso que faz o app abrir na hora. XSS, uma dependência comprometida ou acesso ao perfil do navegador podem expor os dois.
- O código de conexão do bridge de agentes segue a mesma escolha: só é salvo se a sessão for lembrada, e sair da conta o apaga.
- Desconectar apaga token, código e dados. As preferências ficam, separadas por conta.

O token só é enviado a `https://api.github.com`. A CSP do build limita conexões a esse host e ao bridge de agentes em `127.0.0.1`, que não recebe o token, e imagens aos avatares do GitHub. `frame-ancestors` não funciona em meta tag; configure-o no host se precisar.

## Regras do quadro

| Coluna | Condição no GitHub |
|---|---|
| Backlog | Issue aberta com `status:backlog` ou sem label de status |
| Ready, In Progress | Issue aberta com `status:ready` ou `status:in-progress` |
| In Review | Issue aberta com um PR aberto vinculado, inclusive rascunho |
| Done | Issue fechada com um PR vinculado que teve merge |

Issues fechadas sem merge não entram em Done; o quadro mostra quantas e quais são. Se o repositório não tem as labels, o app oferece criá-las no primeiro movimento. Mover só mexe nas labels `status:*`.

Vínculos usam a associação oficial do GitHub, só entre itens do mesmo repositório. Um vínculo escrito na descrição do PR (`Closes #1`) só sai editando a descrição. O GitHub fecha as issues vinculadas apenas em merges para a branch padrão.

## Integração com o GitHub

Medições de dezembro de 2026 em uma conta com 45 repositórios, 68 issues e 113 PRs. “Antes” é a versão 1, sem contar o tempo de conexão, nos 15 repositórios com algum item.

| | Antes | Agora |
|---|---|---|
| Primeiras issues na tela | após cada repositório, em série | 0,9 s |
| Carga completa | 34,5 s em 98 requests | 1,4 s em 10 requests |
| Reabrir o app | carga completa | 0,13 s, com dados locais |
| Mover, fechar, merge, vincular | request e nova carga completa | na hora |
| Escolher projetos | nova carga completa | na hora, sem request |

Alternativas avaliadas para carregar tudo:

| Estratégia | Tempo | Decisão |
|---|---|---|
| Uma query GraphQL com um alias por repositório | 4 a 6 s | O servidor resolve os aliases em série |
| Uma query por repositório, em paralelo | 1,2 s, 15 requests | Cresce com o número de repositórios |
| `search` GraphQL na conta toda, com vínculos | 0,9 a 1,1 s, 1 request por lista | **Usada** |
| Lista de repositórios por GraphQL / REST | 2,5 a 3,5 s / 0,5 s | **REST** |
| Webhooks | tempo real | Exigem um servidor |

Como funciona:

1. Com a sessão lembrada, a tela abre com a cópia local enquanto a sincronização roda.
2. A carga completa busca em paralelo issues abertas, PRs abertos, as 100 issues fechadas mais recentes e os repositórios. CI, conflitos, métodos de merge e labels vêm depois, sem segurar as listas.
3. Com a página visível, a cada minuto busca só o que mudou (`updated:>=`). A cada 15 minutos, ou em Sincronizar, refaz a carga completa, que também percebe itens apagados ou transferidos.
4. Cada ação é uma camada sobre os dados confirmados: aparece no clique e some se o GitHub recusar, sem afetar as outras. Cada uma é um request; trocar de etapa usa dois ou três, com a label nova primeiro, para a issue nunca ficar sem etapa. Ações no mesmo item são enviadas em ordem.
5. O merge envia o commit que você viu (`expectedHeadOid`). Se a branch mudou, o app pede nova confirmação ou o GitHub recusa.

Limites: a busca do GitHub devolve no máximo 1000 resultados por lista e leva alguns segundos para indexar mudanças feitas fora do app. Issues fechadas mais antigas vêm em “Buscar mais antigas”.

## Tema

As cores e a cena são do tema Aurora Fjord de [gdsantana.dev](https://gdsantana.dev). A paleta fica no começo de `src/styles/theme.css`, que monta as escalas do Radix a partir dela; as cores dos projetos ficam em `src/theme/tones.ts`. A cor `danger` foi acrescentada, porque o portfólio não tem uma.

## Código

```text
bridge/       programa local que inicia agentes pelo hc
src/agents/   mensagens entre o dashboard e o bridge
src/domain/   regras do quadro, sem rede nem UI
src/github/   transporte, consultas e mutações
src/store/    dados, ações otimistas, sincronização, sessão, preferências e cache
src/theme/    cores dos projetos e cena ASCII
src/ui/       páginas e componentes
```

Os testes usam respostas simuladas. As leituras foram conferidas com dados reais; as mutações foram validadas contra o schema do GitHub, com IDs inexistentes, e no navegador com respostas simuladas.

Fontes JetBrains Mono e Liberation Mono e cenas de [ascii.rest](https://ascii.rest): licenças em `public/licenses/`.
