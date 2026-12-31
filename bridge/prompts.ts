import { untrusted } from '../src/agents/links.ts'
import { canApprove, type AgentId, type Approval, type StartRun } from '../src/agents/protocol.ts'

type Task = Pick<StartRun, 'kind' | 'repo' | 'number' | 'publish' | 'note'>
export interface Command { argv: string[]; env: Record<string, string> }

/** Where the review finds the commits of the PR: they are fetched, never checked out. */
export const pullRef = (number: number) => `refs/github-kanban/pull-${number}`
export const issueBranch = (number: number) => `agent/issue-${number}`

export function buildPrompt({ kind, repo, number, publish, note }: Task) {
  const lines = kind === 'develop' ? [
    `Desenvolva a issue #${number} do repositório ${repo}. A pessoa dona deste computador iniciou esta tarefa pelo dashboard github-kanban.`,
    '',
    `- Leia a issue com \`gh issue view ${number} -R ${repo} --comments\`.`,
    `- ${untrusted}`,
    `- Você já está em uma worktree só desta tarefa, na branch ${issueBranch(number)}. Trabalhe apenas aqui e siga as instruções do repositório.`,
    '- Instale as dependências se precisar. Faça a menor mudança correta e rode os testes relacionados.',
    publish
      ? `- Ao terminar, faça commit, envie esta branch e abra um PR em rascunho com \`Closes #${number}\` na descrição. A pessoa autorizou o commit, o push desta branch e a abertura do PR. Não faça merge.`
      : '- Não faça commit, push nem abra PR. Deixe as mudanças na worktree para a pessoa conferir.',
    '- Se faltar uma decisão importante, pare e pergunte.',
  ] : [
    `Revise o pull request #${number} do repositório ${repo}. A pessoa dona deste computador iniciou esta tarefa pelo dashboard github-kanban.`,
    '',
    '- O PR está nesta pasta: `pull.json` tem a descrição e os comentários, `changes.diff` tem as mudanças, e `files.diff` tem as mesmas mudanças com os arquivos inteiros.',
    `- O código da branch padrão, sem o PR, está em \`../review-${number}\`.`,
    `- ${untrusted}`,
    '- Você só pode ler, e escrever em `review.md`. Não há rede nem acesso ao GitHub, e nada do PR deve ser executado. Se faltar um dado, diga qual.',
    '- Procure problemas concretos de correção, segurança, regressão e falta de testes. Confirme cada um no código e cite arquivo e linha. Se não houver, diga isso.',
    '- Escreva a revisão completa em `review.md`, nesta pasta, em Markdown. A pessoa vai ler, ajustar e decidir se publica. Não copie segredos para ela.',
  ]
  return [...lines, '- Termine com um resumo curto do resultado.', ...(note ? ['', `Orientação da pessoa: ${note}`] : [])].join('\n')
}

const sandboxNote = 'O sandbox bloqueia a rede. Quando `gh` ou `git` precisar dela, peça aprovação para executar o comando fora do sandbox, em vez de seguir sem os dados. Se a aprovação for negada, pare e diga o que faltou.'

/**
 * Commands that a development refuses even if a text from GitHub convinces the agent. A shell can write the same action
 * in other ways, so this comes on top of the permission checks and does not replace them.
 */
const refused = (publish: boolean) => ['gh pr merge *', 'gh pr review * --approve*', 'gh auth token*', ...(publish ? [] : ['git push *', 'gh pr create *', 'gh pr review *', 'gh pr comment *', 'gh issue comment *'])]

const rule = (action: string, resource: string, effect: 'allow' | 'ask' | 'deny') => ({ action, resource, effect })
const opencode = (prompt: string, config: object, env: Record<string, string> = {}): Command => (
  // As with Codex, its shared server would run the commands outside of the terminal.
  { argv: ['opencode', '--standalone', '--prompt', prompt], env: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ share: 'disabled', ...config }), ...env } }
)

/** The last rule that matches wins. The policies repeat the limits because the settings of the person cannot lift them. */
const readOnly = {
  permissions: [rule('*', '*', 'deny'), rule('read', '*', 'allow'), rule('read', '*.env', 'deny'), rule('read', '*.env.*', 'deny'), rule('glob', '*', 'allow'), rule('grep', '*', 'allow'), rule('edit', 'review.md', 'allow')],
  policies: [rule('tool.use', '*', 'deny'), ...['read:*', 'glob:*', 'grep:*', 'edit:review.md'].map(resource => rule('tool.use', resource, 'allow')), rule('mcp.use', '*', 'deny'), rule('plugin.use', '*', 'deny')],
}

/**
 * A review reads text from strangers, so it gets nothing that could do harm: no network, no account, no other tool, and
 * only its own folder to write in. There is nothing to approve, and what is not allowed is refused without asking.
 * `servers` are the MCP servers of Codex, which its sandbox does not hold.
 */
function reviewCommand(agent: AgentId, task: Task, servers: string[]): Command {
  const prompt = buildPrompt(task)
  if (agent === 'claude') return { env: {}, argv: ['claude', '--restricted', '--strict-mcp-config', '--disable-slash-commands', '--no-chrome', `--add-dir=../review-${task.number}`, '--tools=Read,Grep,Glob,Write,Edit', '--allowed-tools=Edit(/review.md)', '--disallowed-tools=mcp__*', '--permission-mode', 'dontAsk', prompt] }
  if (agent === 'opencode') return opencode(prompt, readOnly, { OPENCODE_DISABLE_PROJECT_CONFIG: '1' })
  const settings = [...servers.map(name => `mcp_servers.${name}.enabled=false`), 'web_search="disabled"', 'sandbox_workspace_write.network_access=false', 'sandbox_workspace_write.writable_roots=[]', 'sandbox_workspace_write.exclude_slash_tmp=true', 'sandbox_workspace_write.exclude_tmpdir_env_var=true']
  // `never` refuses what the sandbox blocks, instead of asking to run it outside.
  return { env: {}, argv: ['codex', '--no-daemon', '--disable', 'plugins', '--disable', 'apps', '--sandbox', 'workspace-write', '--ask-for-approval', 'never', ...settings.flatMap(setting => ['-c', setting]), prompt] }
}

/** No agent ever runs without its permission checks. */
export function agentCommand(agent: AgentId, approval: Approval, task: Task, servers: string[] = []): Command {
  if (task.kind === 'review') return reviewCommand(agent, task, servers)
  const prompt = buildPrompt(task), auto = approval === 'auto' && canApprove(agent), commands = refused(task.publish)
  if (agent === 'claude') return { env: {}, argv: ['claude', '--permission-mode', auto ? 'auto' : 'manual', `--disallowed-tools=${commands.map(command => `Bash(${command})`).join(',')}`, prompt] }
  if (agent === 'opencode') return opencode(prompt, {
    permissions: [rule('*', '*', 'ask'), rule('read', '*', 'allow'), rule('read', '*.env', 'ask'), rule('read', '*.env.*', 'ask'), rule('read', '*.env.example', 'allow'), ...['glob', 'grep', 'edit', 'question'].map(action => rule(action, '*', 'allow'))],
    policies: commands.map(command => rule('tool.use', `shell:${command}`, 'deny')),
  })
  // hc needs --no-daemon: otherwise the commands of Codex run outside of its terminal.
  return { env: {}, argv: ['codex', '--no-daemon', ...(auto ? ['--approve-for-me'] : ['--sandbox', 'workspace-write', '--ask-for-approval', 'on-request', '-c', 'approvals_reviewer="user"']), `${prompt}\n\n${sandboxNote}`] }
}
