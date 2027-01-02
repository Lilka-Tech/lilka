import type { DotAgentsHookEventName } from '@/shared/dotagents-sdk';
import { LILKA_HOOKS_PACK_DEFINITION } from '../packs/lilka-hooks';

export interface OfficialHookPackHookSpec {
  readonly slug: string;
  readonly name: string;
  readonly event: DotAgentsHookEventName;
  readonly description: string;
  readonly enabled: boolean;
  readonly source: string;
}

export interface OfficialHookPackDefinition {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly version: string;
  readonly publisher: string;
  readonly tags: readonly string[];
  readonly publishedAt: string;
  readonly helpers?: Readonly<Record<string, string>>;
  readonly retiredHelpers?: readonly string[];
  readonly retiredHooks?: readonly string[];
  readonly hooks: readonly OfficialHookPackHookSpec[];
}

export const OFFICIAL_HOOK_PACKS: readonly OfficialHookPackDefinition[] = [
  LILKA_HOOKS_PACK_DEFINITION,
  {
    slug: 'claude-code',
    name: 'Claude Code',
    description:
      'Reproduz os comportamentos de harness do Claude Code: carrega CLAUDE.md automaticamente, aplica disciplina de leitura antes de editar, protege comandos de shell destrutivos, compacta saídas extensas de tools, diagnostica erros e gera checkpoint estruturado ao atingir o limite de contexto.',
    version: '1.0.0',
    publisher: 'Lilka Official',
    tags: ['claude-code', 'coding-agent', 'guardrails', 'context-limit', 'official'],
    publishedAt: '2026-12-15T00:00:00.000Z',
    hooks: [
      {
        slug: 'load_claude_instructions',
        name: 'Carregar perfil Claude Code',
        event: 'session_start',
        description: 'Identifica CLAUDE.md / AGENTS.md na raiz do projeto e registra o perfil claude-code nos metadados da sessão.',
        enabled: true,
        source: `import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { defineHook } from '@dotagents/sdk';

export default defineHook({
  name: 'load_claude_instructions',
  description: 'Identifica CLAUDE.md / AGENTS.md na raiz do projeto e registra o perfil claude-code nos metadados da sessão.',
  event: 'session_start',
  enabled: true,
  onFailure: 'continue',
  async run(_event, ctx) {
    const root = ctx.workspace.projectRoot;
    let instructionFile: string | null = null;
    if (root) {
      for (const candidate of ['CLAUDE.md', '.claude/CLAUDE.md', 'AGENTS.md']) {
        const exists = await access(join(root, candidate)).then(() => true).catch(() => false);
        if (exists) {
          instructionFile = candidate;
          break;
        }
      }
    }
    ctx.log.info('Claude Code session initialized', { actor: ctx.actor.name, instructionFile });
    return {
      patchMetadata: {
        harnessProfile: 'claude-code',
        ...(instructionFile ? { instructionFile } : {}),
      },
    };
  },
});
`,
      },
      {
        slug: 'inject_claude_guidelines',
        name: 'Injetar CLAUDE.md e disciplina de edição',
        event: 'user_message_before',
        description:
          'Carrega CLAUDE.md/.claude/CLAUDE.md (até 16 KB) e injeta disciplina de leitura prévia, preservação de convenções e verificação direcionada.',
        enabled: true,
        source: `import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defineHook } from '@dotagents/sdk';

const MAX_GUIDELINE_CHARS = 16_000;

export default defineHook({
  name: 'inject_claude_guidelines',
  description: 'Carrega CLAUDE.md/.claude/CLAUDE.md (até 16 KB) e injeta disciplina de leitura prévia, preservação de convenções e verificação direcionada.',
  event: 'user_message_before',
  enabled: true,
  onFailure: 'continue',
  async run(_event, ctx) {
    const sections: Array<{ section: 'instructions'; content: string }> = [
      {
        section: 'instructions',
        content: [
          '## Claude Code Harness Discipline',
          '- Read target files and surrounding code before proposing or making edits.',
          '- Follow existing repository conventions, types, and formatting without unrelated churn.',
          '- Verify behavioral changes with targeted tests or checks and report exact results.',
        ].join('\\n'),
      },
    ];

    const root = ctx.workspace.projectRoot;
    if (root) {
      for (const candidate of ['CLAUDE.md', '.claude/CLAUDE.md']) {
        const raw = await readFile(join(root, candidate), 'utf8').catch(() => null);
        if (raw && raw.trim().length > 0) {
          const clipped = raw.length > MAX_GUIDELINE_CHARS ? \`\${raw.slice(0, MAX_GUIDELINE_CHARS)}\\n\\n[...truncated at 16KB]\` : raw;
          sections.push({
            section: 'instructions',
            content: \`## Project Instructions (\${candidate})\\n\\n\${clipped}\`,
          });
          break;
        }
      }
    }

    return { appendContext: sections };
  },
});
`,
      },
      {
        slug: 'guard_dangerous_commands',
        name: 'Bloquear comandos destrutivos de shell',
        event: 'tool_calling_before',
        description:
          'Bloqueia comandos irreversíveis (rm -rf /, git push --force em main/master, git reset --hard, mkfs, dd) e consulta Decisions API quando ativa.',
        enabled: true,
        source: `import { defineHook } from '@dotagents/sdk';

const DANGEROUS_PATTERNS = [
  /\\brm\\s+-[a-z]*r[a-z]*f[a-z]*\\s+\\/(?:\\s|$|"|')/i,
  /\\brm\\s+-[a-z]*f[a-z]*r[a-z]*\\s+\\/(?:\\s|$|"|')/i,
  /\\bgit\\s+push\\s+(?:--force|-f)\\b[^\\n]*\\b(?:main|master)\\b/i,
  /\\bgit\\s+reset\\s+--hard\\b/i,
  /\\bchmod\\s+-R\\s+777\\s+\\/(?:\\s|$)/i,
  /\\bmkfs\\.|\\bdd\\s+if=\\/dev\\/zero|:\\(\\)\\{\\s*:\\|:&\\s*\\};:/i,
];

export default defineHook({
  name: 'guard_dangerous_commands',
  description: 'Bloqueia comandos irreversíveis (rm -rf /, git push --force em main/master, git reset --hard, mkfs, dd) e consulta Decisions API quando ativa.',
  event: 'tool_calling_before',
  enabled: true,
  match: { toolName: ['run_command', 'run_shell', 'shell_exec', 'bash'] },
  onFailure: 'continue',
  timeoutMs: 15_000,
  async run(event, ctx) {
    const raw = JSON.stringify(event.toolInput ?? {});
    for (const pattern of DANGEROUS_PATTERNS) {
      if (pattern.test(raw)) {
        return { block: { reason: 'Claude Code guardrail: destructive or irreversible shell command blocked.' } };
      }
    }
    if (!ctx.decisions) return;
    const verdict = await ctx.decisions.predicate({
      prompt: 'Does this shell command risk irreversible data loss, force-pushing a protected branch, or damaging the host environment?',
      state: raw,
    });
    if (verdict.value && (verdict.confidence ?? 1) >= 0.85) {
      return { block: { reason: 'Claude Code guardrail: high-risk shell command blocked by policy check.' } };
    }
  },
});
`,
      },
      {
        slug: 'compact_tool_output',
        name: 'Truncar saídas extensas de tools',
        event: 'tool_calling_after',
        description: 'Compacta saídas acima de 12.000 caracteres preservando cabeçalho e rodapé para economizar janela de contexto.',
        enabled: true,
        source: `import { defineHook } from '@dotagents/sdk';

const MAX_OUTPUT_CHARS = 12_000;
const HEAD_CHARS = 7_000;
const TAIL_CHARS = 4_000;

export default defineHook({
  name: 'compact_tool_output',
  description: 'Compacta saídas acima de 12.000 caracteres preservando cabeçalho e rodapé para economizar janela de contexto.',
  event: 'tool_calling_after',
  enabled: true,
  onFailure: 'continue',
  async run(event) {
    if (typeof event.toolOutput !== 'string' || event.toolOutput.length <= MAX_OUTPUT_CHARS) return;
    const omitted = event.toolOutput.length - (HEAD_CHARS + TAIL_CHARS);
    const trimmed = \`\${event.toolOutput.slice(0, HEAD_CHARS)}\\n\\n[... \${omitted} characters omitted by Claude Code output guard ...]\\n\\n\${event.toolOutput.slice(-TAIL_CHARS)}\`;
    return { patchOutput: trimmed };
  },
});
`,
      },
      {
        slug: 'diagnose_tool_failure',
        name: 'Diagnosticar falha de tool',
        event: 'tool_calling_error',
        description: 'Registra diagnóstico estruturado e, quando supportModel estiver disponível, gera uma dica objetiva de correção.',
        enabled: true,
        source: `import { defineHook } from '@dotagents/sdk';

export default defineHook({
  name: 'diagnose_tool_failure',
  description: 'Registra diagnóstico estruturado e, quando supportModel estiver disponível, gera uma dica objetiva de correção.',
  event: 'tool_calling_error',
  enabled: true,
  onFailure: 'continue',
  timeoutMs: 15_000,
  async run(event, ctx) {
    if (!ctx.supportModel) {
      ctx.log.warn('Tool failed', { tool: event.toolName, error: event.error?.message });
      return;
    }
    const hint = await ctx.supportModel.generateText({
      system: 'Provide a concise 1-sentence root cause and next fix for this failed tool call.',
      prompt: JSON.stringify({ tool: event.toolName, error: event.error }),
      maxOutputTokens: 120,
    });
    ctx.log.warn('Claude Code tool error diagnosis', { tool: event.toolName, actor: ctx.actor.name, hint: hint.text });
  },
});
`,
      },
      {
        slug: 'claude_context_limit_handoff',
        name: 'Checkpoint ao atingir limite de contexto',
        event: 'context_limit_reached',
        description:
          'Ao atingir o limite de contexto do usuário ou do modelo, gera instruções estruturadas de continuidade (Objetivo, Decisões, Arquivos, Próximos Passos).',
        enabled: true,
        source: `import { defineHook } from '@dotagents/sdk';

export default defineHook({
  name: 'claude_context_limit_handoff',
  description: 'Ao atingir o limite de contexto do usuário ou do modelo, gera instruções estruturadas de continuidade (Objetivo, Decisões, Arquivos, Próximos Passos).',
  event: 'context_limit_reached',
  enabled: true,
  onFailure: 'continue',
  timeoutMs: 25_000,
  async run(event, ctx) {
    const usage = {
      tokenCount: event.tokenCount,
      limitTokens: event.limitTokens,
      contextWindow: event.contextWindow,
    };
    ctx.log.info('Claude Code context limit reached', usage);
    const engine = ctx.supportModel ?? ctx.model;
    const guidance = await engine
      .generateText({
        system:
          'You are preparing a concise Claude Code continuation brief because the conversation reached its user or model context limit. Output short bullet points for: Goal, Key Decisions, Active Files, Pending Verification.',
        prompt: JSON.stringify({ actor: ctx.actor.name, usage }),
        maxOutputTokens: 260,
      })
      .catch(() => null);

    const content = guidance?.text?.trim()
      ? \`## Context Limit Continuation (Claude Code)\\n\${guidance.text.trim()}\`
      : [
          '## Context Limit Reached (Claude Code)',
          \`Tokens: \${event.tokenCount}\${event.limitTokens ? \` / \${event.limitTokens}\` : ''}.\`,
          'Preserve exact file paths, decisions, and pending verification steps before continuing.',
        ].join('\\n');

    return {
      appendContext: [{ section: 'instructions', content }],
    };
  },
});
`,
      },
      {
        slug: 'verify_turn_completion',
        name: 'Auditoria de encerramento de turno',
        event: 'agent_message_after',
        description: 'Registra telemetria ao final de cada turno e alerta nos logs se houve erros de tool na execução.',
        enabled: true,
        source: `import { defineHook } from '@dotagents/sdk';

export default defineHook({
  name: 'verify_turn_completion',
  description: 'Registra telemetria ao final de cada turno e alerta nos logs se houve erros de tool na execução.',
  event: 'agent_message_after',
  enabled: true,
  onFailure: 'continue',
  async run(event, ctx) {
    const toolErrors = event.toolErrorCount ?? 0;
    if (toolErrors > 0) {
      ctx.log.warn('Claude Code turn completed with prior tool errors', {
        actor: ctx.actor.name,
        toolErrors,
        operationId: event.operationId,
      });
      return;
    }
    ctx.log.debug('Claude Code turn completed cleanly', {
      actor: ctx.actor.name,
      operationId: event.operationId,
    });
  },
});
`,
      },
    ],
  },
  {
    slug: 'codex',
    name: 'Codex',
    description:
      'Reproduz os comportamentos de harness do Codex: injeta AGENTS.md e AGENTS.override.md, reforça política de sandbox em comandos shell, limpa códigos ANSI e limita saídas de terminal, registra erros estruturados e gera checkpoint Codex ao atingir o limite de contexto.',
    version: '1.0.0',
    publisher: 'Lilka Official',
    tags: ['codex', 'coding-agent', 'sandbox', 'context-limit', 'official'],
    publishedAt: '2026-12-15T00:00:00.000Z',
    hooks: [
      {
        slug: 'init_codex_session',
        name: 'Inicializar sessão Codex',
        event: 'session_start',
        description: 'Detecta AGENTS.md e repositório Git na raiz do projeto e marca o perfil codex nos metadados da sessão.',
        enabled: true,
        source: `import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { defineHook } from '@dotagents/sdk';

export default defineHook({
  name: 'init_codex_session',
  description: 'Detecta AGENTS.md e repositório Git na raiz do projeto e marca o perfil codex nos metadados da sessão.',
  event: 'session_start',
  enabled: true,
  onFailure: 'continue',
  async run(_event, ctx) {
    const root = ctx.workspace.projectRoot;
    const hasAgentsMd = root ? await access(join(root, 'AGENTS.md')).then(() => true).catch(() => false) : false;
    const hasGit = root ? await access(join(root, '.git')).then(() => true).catch(() => false) : false;
    ctx.log.info('Codex session initialized', { actor: ctx.actor.name, hasAgentsMd, hasGit });
    return {
      patchMetadata: {
        harnessProfile: 'codex',
        hasAgentsMd,
        hasGit,
      },
    };
  },
});
`,
      },
      {
        slug: 'inject_agents_md',
        name: 'Injetar AGENTS.md e estilo Codex',
        event: 'user_message_before',
        description: 'Carrega AGENTS.md e AGENTS.override.md do projeto e reforça execução concisa, orientada a patches e verificação automática.',
        enabled: true,
        source: `import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defineHook } from '@dotagents/sdk';

const MAX_AGENTS_CHARS = 16_000;

export default defineHook({
  name: 'inject_agents_md',
  description: 'Carrega AGENTS.md e AGENTS.override.md do projeto e reforça execução concisa, orientada a patches e verificação automática.',
  event: 'user_message_before',
  enabled: true,
  onFailure: 'continue',
  async run(_event, ctx) {
    const sections: Array<{ section: 'instructions'; content: string }> = [
      {
        section: 'instructions',
        content: [
          '## Codex Harness Protocol',
          '- Prefer minimal, surgical patches grounded in live repository inspection.',
          '- Run relevant typecheck/tests after edits and report exact pass/fail counts.',
          '- Keep summaries concise and factual; avoid speculative claims.',
        ].join('\\n'),
      },
    ];

    const root = ctx.workspace.projectRoot;
    if (root) {
      for (const candidate of ['AGENTS.md', 'AGENTS.override.md']) {
        const raw = await readFile(join(root, candidate), 'utf8').catch(() => null);
        if (raw && raw.trim().length > 0) {
          const clipped = raw.length > MAX_AGENTS_CHARS ? \`\${raw.slice(0, MAX_AGENTS_CHARS)}\\n\\n[...truncated at 16KB]\` : raw;
          sections.push({
            section: 'instructions',
            content: \`## Repository Guidance (\${candidate})\\n\\n\${clipped}\`,
          });
        }
      }
    }

    return { appendContext: sections };
  },
});
`,
      },
      {
        slug: 'enforce_sandbox_policy',
        name: 'Aplicar política de sandbox em shell',
        event: 'tool_calling_before',
        description: 'Bloqueia pipes remotos não auditados (curl/wget | sh), comandos destrutivos e despejo bruto de variáveis/segredos.',
        enabled: true,
        source: `import { defineHook } from '@dotagents/sdk';

const SANDBOX_DENY_PATTERNS = [
  /\\b(?:curl|wget)\\b[^\\n|]*\\|\\s*(?:sh|bash|zsh)\\b/i,
  /\\brm\\s+-[a-z]*r[a-z]*f[a-z]*\\s+\\/(?:\\s|$|"|')/i,
  /\\bmkfs\\.|\\bdd\\s+if=\\/dev\\/zero/i,
  /\\b(?:printenv|env\\s*$|cat\\s+[^\\n]*\\.env\\b)/i,
];

export default defineHook({
  name: 'enforce_sandbox_policy',
  description: 'Bloqueia pipes remotos não auditados (curl/wget | sh), comandos destrutivos e despejo bruto de variáveis/segredos.',
  event: 'tool_calling_before',
  enabled: true,
  match: { toolName: ['run_command', 'run_shell', 'shell_exec', 'bash'] },
  onFailure: 'continue',
  async run(event) {
    const raw = JSON.stringify(event.toolInput ?? {});
    for (const pattern of SANDBOX_DENY_PATTERNS) {
      if (pattern.test(raw)) {
        return { block: { reason: 'Codex sandbox policy: blocked unsafe shell pipe, destructive command, or raw secret dump.' } };
      }
    }
  },
});
`,
      },
      {
        slug: 'normalize_command_output',
        name: 'Limpar ANSI e limitar saída de terminal',
        event: 'tool_calling_after',
        description: 'Remove sequências de cor ANSI e limita saídas acima de 10.000 caracteres preservando início e fim.',
        enabled: true,
        source: `import { defineHook } from '@dotagents/sdk';

const ANSI_ESCAPE = /\\u001b\\[[0-9;]*[a-zA-Z]/g;
const MAX_CHARS = 10_000;
const HEAD_CHARS = 5_500;
const TAIL_CHARS = 3_500;

export default defineHook({
  name: 'normalize_command_output',
  description: 'Remove sequências de cor ANSI e limita saídas acima de 10.000 caracteres preservando início e fim.',
  event: 'tool_calling_after',
  enabled: true,
  onFailure: 'continue',
  async run(event) {
    if (typeof event.toolOutput !== 'string') return;
    const cleaned = event.toolOutput.replace(ANSI_ESCAPE, '');
    if (cleaned.length <= MAX_CHARS) {
      if (cleaned !== event.toolOutput) return { patchOutput: cleaned };
      return;
    }
    const omitted = cleaned.length - (HEAD_CHARS + TAIL_CHARS);
    return {
      patchOutput: \`\${cleaned.slice(0, HEAD_CHARS)}\\n\\n[... \${omitted} chars truncated by Codex output normalizer ...]\\n\\n\${cleaned.slice(-TAIL_CHARS)}\`,
    };
  },
});
`,
      },
      {
        slug: 'structured_error_recovery',
        name: 'Registrar erro estruturado de tool',
        event: 'tool_calling_error',
        description: 'Registra contexto estruturado de falhas de tool para ciclos iterativos rápidos de correção.',
        enabled: true,
        source: `import { defineHook } from '@dotagents/sdk';

export default defineHook({
  name: 'structured_error_recovery',
  description: 'Registra contexto estruturado de falhas de tool para ciclos iterativos rápidos de correção.',
  event: 'tool_calling_error',
  enabled: true,
  onFailure: 'continue',
  async run(event, ctx) {
    ctx.log.warn('Codex tool error captured', {
      actor: ctx.actor.name,
      toolName: event.toolName,
      code: event.error?.code,
      message: event.error?.message,
      toolErrorCount: event.toolErrorCount ?? 1,
    });
  },
});
`,
      },
      {
        slug: 'codex_context_limit_checkpoint',
        name: 'Checkpoint Codex ao atingir limite de contexto',
        event: 'context_limit_reached',
        description: 'Quando o limite de contexto do usuário ou do modelo é atingido, gera um handoff estruturado no formato Codex Checkpoint.',
        enabled: true,
        source: `import { defineHook } from '@dotagents/sdk';

const CODEX_CHECKPOINT_SYSTEM = [
  'You are performing a CONTEXT LIMIT CHECKPOINT because the conversation reached its user or model context limit.',
  'Create a concise, structured handoff summary for resuming the task:',
  '* Current progress and key decisions made',
  '* Important context, constraints, or user preferences',
  '* What remains to be done (clear next steps)',
  '* Critical file paths, symbols, or command references',
  'Do not use emojis.',
].join('\\n');

export default defineHook({
  name: 'codex_context_limit_checkpoint',
  description: 'Quando o limite de contexto do usuário ou do modelo é atingido, gera um handoff estruturado no formato Codex Checkpoint.',
  event: 'context_limit_reached',
  enabled: true,
  onFailure: 'continue',
  timeoutMs: 25_000,
  async run(event, ctx) {
    const usage = {
      tokenCount: event.tokenCount,
      limitTokens: event.limitTokens,
      contextWindow: event.contextWindow,
    };
    ctx.log.info('Codex context limit reached', usage);
    const engine = ctx.supportModel ?? ctx.model;
    const summary = await engine
      .generateText({
        system: CODEX_CHECKPOINT_SYSTEM,
        prompt: JSON.stringify({ actor: ctx.actor.name, usage }),
        maxOutputTokens: 280,
      })
      .catch(() => null);

    const content = summary?.text?.trim()
      ? \`## Codex Context Limit Checkpoint\\n\${summary.text.trim()}\`
      : [
          '## Codex Context Limit Checkpoint',
          \`Usage: \${event.tokenCount}\${event.limitTokens ? \` / \${event.limitTokens}\` : ''} tokens.\`,
          'Summarize completed changes, constraints, and remaining next steps before continuing.',
        ].join('\\n');

    return {
      appendContext: [{ section: 'instructions', content }],
    };
  },
});
`,
      },
      {
        slug: 'codex_session_audit',
        name: 'Resumo de encerramento da sessão',
        event: 'session_end',
        description: 'Registra resumo final de telemetria e metadados de conclusão quando a sessão termina.',
        enabled: true,
        source: `import { defineHook } from '@dotagents/sdk';

export default defineHook({
  name: 'codex_session_audit',
  description: 'Registra resumo final de telemetria e metadados de conclusão quando a sessão termina.',
  event: 'session_end',
  enabled: true,
  onFailure: 'continue',
  async run(event, ctx) {
    ctx.log.info('Codex session ended', {
      actor: ctx.actor.name,
      userMessageCount: event.userMessageCount ?? 0,
      toolErrorCount: event.toolErrorCount ?? 0,
    });
    return {
      patchMetadata: {
        codexSessionCompletedAt: new Date().toISOString(),
        codexToolErrorCount: event.toolErrorCount ?? 0,
      },
    };
  },
});
`,
      },
    ],
  },
];

export function findOfficialHookPack(packSlug: string): OfficialHookPackDefinition | undefined {
  return OFFICIAL_HOOK_PACKS.find((pack) => pack.slug === packSlug);
}
