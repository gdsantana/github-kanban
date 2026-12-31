# Agentes pelo dashboard: pesquisa e PoC

Dezembro de 2026. Objetivo: a partir de uma issue ou de um PR no dashboard, iniciar um agente de código em um computador escolhido e acompanhar o resultado.

## Conclusão

É viável sem servidor na nuvem. A PoC tem dois caminhos, e a recomendação é manter os dois:

| | Link | Bridge |
|---|---|---|
| Menu | “Abrir no Claude Code” ou “Abrir no Codex” | “Desenvolver com agente…” ou “Revisar com agente…” |
| Instalação | Nenhuma além do agente | `npm run bridge` e o `hc` |
| Site publicado | Sem permissão de rede local | Precisa da permissão do navegador |
| Computador | Só o que está em uso | Qualquer um conectado ao `hc` |
| Início | A pessoa tecla Enter no agente | Automático |
| Estado e terminal no quadro | Não | Sim |

## Link

O dashboard gera um link oficial do agente, com o repositório e a tarefa já escrita:

- [Claude Code](https://code.claude.com/docs/en/deep-links): `claude-cli://open?repo=dono/nome&q=…`. Abre um terminal no clone usado por último com o `claude`.
- [Codex](https://developers.openai.com/codex/app/commands): `codex://new?originUrl=…&prompt=…`. Abre o app no projeto com esse remoto.

O agente dos links e as instruções extras para desenvolver e revisar ficam na página **Agentes**.

Os dois agentes só preenchem o texto; quem envia é a pessoa. Isso é proposital: qualquer site pode abrir um link desses. O Herdr não registra um esquema de link. Criar um próprio que execute sem confirmar permitiria que qualquer página iniciasse agentes, então o início automático fica com o bridge, que exige o código de conexão.

## Bridge

O bridge é um programa pequeno no computador onde o navegador está aberto. Ele fala com o `hc` (herdr-core), que já mantém terminais persistentes, informa o estado dos agentes e alcança outros computadores por SSH.

```text
navegador ── HTTP em 127.0.0.1:4319 ──> bridge ── JSON-RPC (hc connect) ──> hc ──┬─> este computador
   │                                                                             └─ SSH ─> outros
   └── api.github.com (o token do GitHub só vai para cá)
```

1. A pessoa escolhe computador e agente. Para desenvolver, também as permissões e se ele pode abrir um PR.
2. O bridge atualiza o clone e cria uma worktree em `.worktree/`:
   - **Desenvolver:** branch `agent/issue-N`, a partir da branch padrão.
   - **Revisar:** a branch padrão em `review-N`, e o PR como texto em uma pasta nova `review-N-pull.*`, onde o agente roda.
3. O `hc` abre o Claude Code, o Codex ou o OpenCode nessa pasta, com as instruções da tarefa. Se o Herdr estiver aberto, o agente aparece como uma aba no espaço do repositório.
4. O dashboard mostra o estado no card e o terminal em um diálogo, de onde dá para mandar mensagens, responder permissões e encerrar. “Avisar neste navegador” mostra um aviso quando um agente precisa de você ou termina.
5. A issue vai para In Progress, se essa opção ficar ligada. Se o agente abrir um PR com `Closes #N`, o quadro já a mostra em In Review.

O bridge não guarda execuções: elas são terminais do `hc` com labels, então continuam se o navegador ou o bridge fechar.

### Usar o bridge

Requer Node.js 22.18+ ou 24+, `hc`, `gh` conectado e um agente instalado.

```sh
npm run bridge                                      # dashboard em localhost
npm run bridge -- --origin https://seu-dashboard    # dashboard publicado
npm run bridge -- --root ~/Documents/projetos       # clones fora da home
npm run bridge -- --new-code                        # troca o código e desconecta os navegadores
npm run bridge -- --no-herdr                        # não abre os agentes na janela do Herdr
```

Cole o código mostrado na página **Agentes**. Para outro computador: `hc machine add usuario@host`. O repositório precisa estar clonado nele, até dois níveis abaixo da home, e a revisão precisa do `gh` conectado nele.

## Alternativas avaliadas

| Opção | Roda nos seus computadores | Por que não foi a escolhida |
|---|---|---|
| **Bridge local + `hc`** | Sim, vários | **Usada na PoC** |
| **Links dos agentes** | Só no computador em uso | **Usada na PoC** |
| [Claude Code Remote Control](https://code.claude.com/docs/en/remote-control) | Sim | Pronto e bom para acompanhar pelo celular, mas só para Claude e pela interface do claude.ai. A documentação não descreve uma API para outro site criar sessões |
| [Tarefas agendadas do Claude Code, com gatilho de API](https://code.claude.com/docs/en/routines) | Não por padrão; há ambientes próprios para organizações | Um POST inicia a sessão, mas cada tarefa tem o seu token, só há Claude, e o recurso está em prévia |
| [API de tarefas do GitHub](https://docs.github.com/en/rest/agent-tasks/agent-tasks) | Não | Em prévia; iniciar exige Copilot Business ou Enterprise |
| GitHub Actions com runner próprio | Sim | Funciona de qualquer lugar, mas pede um workflow por repositório, e o GitHub [desaconselha runners próprios em repositórios públicos](https://docs.github.com/en/actions/reference/security/secure-use), como vários destes |
| [Vibe Kanban](https://github.com/BloopAI/vibe-kanban) | Sim | O projeto anunciou o encerramento |

## Segurança

Quem controla o bridge executa agentes no computador, e qualquer pessoa pode escrever em uma issue ou PR público. Por isso:

**Conexão**

- O bridge só escuta em `127.0.0.1`. Ele exige a origem do dashboard, o host local (contra DNS rebinding) e a prova de um código de 256 bits.
- O código nunca é enviado. O dashboard assina cada pedido com ele, e o bridge assina cada resposta. Um programa que ocupe a porta 4319 não aprende o código nem consegue se passar pelo bridge. Cada pedido vale uma vez, por até um minuto, e deixa de valer se o bridge reiniciar.
- O código é salvo só para a conta lembrada que o usou, e termina com a sessão do GitHub em todas as abas. Se ele vazar, encerre o bridge e inicie com `--new-code`, que cria outro.
- O dashboard local usa as portas 5319 e 5320, e não as do Vite. Assim, outro projeto não abre no mesmo endereço e não lê o que o navegador salvou.
- O dashboard só alcança terminais iniciados por ele, e nenhum valor do navegador entra no texto de um comando de shell.

**Revisão**

A revisão lê texto de estranhos, então roda isolada. O bridge busca o PR e o entrega como texto. O agente não tem rede, conta do GitHub, servidores MCP nem pedidos de permissão, e só escreve na pasta da revisão. A pessoa lê o resultado, ajusta e publica pelo dashboard, como comentário no commit revisado.

| Agente | Como é isolado |
|---|---|
| Claude Code | `--restricted`, só com ferramentas de arquivo; lê apenas a pasta da revisão e a branch padrão |
| Codex | Sandbox sem rede, que só escreve na pasta da revisão; `never` recusa sair dele. Pode ler outros arquivos do computador |
| OpenCode | Regras que negam tudo, menos ler o projeto e escrever `review.md` |

Se um PR convencer o agente a copiar um segredo, ele só chega ao texto da revisão. Leia antes de publicar.

**Desenvolvimento**

- O agente precisa de shell e da conta para trabalhar, então aqui o limite são as permissões dele. Nenhum agente roda sem elas.
- Em um repositório público, o diálogo avisa e começa em “Perguntar quando precisar de permissão”. O OpenCode sempre pergunta.
- Publicar começa desligado. Sem essa escolha, o Claude Code e o OpenCode recusam os comandos comuns de push, PR e comentário. Um shell pode fazer o mesmo de outras formas, então confira os comandos que você aprova.
- Uma tecla só vale para a pergunta que estava na tela. Se ela mudou, o bridge recusa.

**Links**

Pelo link valem as permissões que o agente já tem no computador. Se o Codex estiver configurado com `danger-full-access` e `never`, por exemplo, ele executa tudo sem perguntar. Para PRs de outras pessoas, use “Revisar com agente…”.

**Riscos aceitos**

- Um XSS no dashboard daria acesso aos agentes, não só ao GitHub.
- Um programa que já roda com o seu usuário pode ler o código no arquivo do bridge, mas ele também já pode executar o que quiser.
- O `hc` entrega a tecla logo depois da conferência. Se alguém responder à mesma pergunta no terminal nesse instante, ela pode cair na pergunta seguinte.

## O que foi testado

| Teste | Resultado |
|---|---|
| Claude Code, Codex e OpenCode revisando o PR #1, isolados | Os três escreveram `review.md`, sem alterar o clone |
| Tentativas de sair do isolamento, nos três agentes | Rede, shell ou escrita fora da pasta foram recusados. No Codex, também o `hc` e o `gh` |
| Do navegador: revisar, editar e publicar, no Chrome 159 com o build de produção | Funciona, com o GitHub simulado |
| Outro programa na porta 4319 | Não recebe o código, e o dashboard recusa a resposta |
| Pergunta de permissão do Claude Code e do OpenCode | A tecla com a tela antiga é recusada; com a atual, vale |
| `git push` sem a opção de publicar, no Claude Code | Negado |
| Aba no Herdr | Abre no espaço do repositório, sem mudar o foco |
| Codex desenvolvendo uma issue simulada | Fez a mudança certa na worktree |
| Outro computador | Só simulado: uma segunda sessão do `hc` nesta máquina, com um agente falso |
| Reinício do bridge, encerrar, remover, tarefa duplicada | Funcionam |
| Link do Claude Code no build de produção | O Chrome pede a abertura do link certo; o terminal não foi aberto no teste |
| Build de produção simulando um site público | Conecta depois da permissão de rede local; sem ela, avisa |

Os agentes rodaram em um clone separado.

**Não testado:**

- A abertura dos links nos apps. No Codex, falta confirmar se o endereço HTTPS encontra clones feitos por SSH.
- Commit, push e abertura de PR por um agente, e a publicação da revisão no GitHub real. O Codex deve pedir aprovação também para gravar no `.git`, que fica fora da worktree.
- Computadores reais por SSH, e a aba deles no Herdr: os três cadastrados no `hc` estavam inacessíveis.
- O site publicado na Azion, os avisos do sistema, Firefox e Safari.

## Limites

- **Navegador:** Chrome e [Firefox](https://support.mozilla.org/en-US/kb/control-personal-device-local-network-permissions-firefox) pedem [permissão para acessar o computador](https://developer.chrome.com/blog/local-network-access). O Safari ainda trata `http://127.0.0.1` como conteúdo misto em sites HTTPS ([bug aberto](https://bugs.webkit.org/show_bug.cgi?id=171934)); nele, use os links ou o dashboard em localhost.
- **Celular:** não alcança o bridge, que só existe no computador.
- **Worktrees e pastas de revisão:** não são apagadas, para não perder mudanças nem textos.
- **OpenCode:** sem uma conta configurada, ele usa um modelo gratuito de terceiros. Configure uma antes de usá-lo em código privado. A opção marcada em uma pergunta só aparece no terminal.
- **Codex:** não avisa quando para na pergunta de confiança. O estado fica em “Iniciando”.

## Próximos passos

1. Ligar um dos computadores do homelab e repetir o teste nele.
2. Rodar uma issue pequena até o PR em rascunho, com “Enviar a branch e abrir um PR” ligado.
3. Usar pelo celular: o bridge servir o próprio dashboard e o [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) publicá-lo só na rede privada. Exige aceitar esse host e essa origem.
4. Iniciar o bridge com o sistema (launchd ou systemd).
5. Limpar worktrees depois do merge.
