import type { OfficialHookPackDefinition } from '../../catalog/official-hook-packs.catalog';
import { LILKA_HOOKS_FRONTMATTER_HELPER, LILKA_HOOKS_SCOPES_HELPER, LILKA_HOOKS_SEARCH_HELPER, LILKA_HOOKS_SESSION_CACHE_HELPER } from './helpers-core.data';
import { LILKA_HOOKS_EVALS_HELPER } from './helpers-evals.data';
import {
  LILKA_HOOKS_CONSOLIDATION_HELPER,
  LILKA_HOOKS_CONTEXT_HELPER,
  LILKA_HOOKS_FACTS_HELPER,
  LILKA_HOOKS_IMPORT_MEMORY_HELPER,
  LILKA_HOOKS_WORK_MEMORY_HELPER,
} from './helpers-memory.data';
import { LILKA_HOOKS_PROMPTS_HELPER } from './helpers-prompts.data';
import { LILKA_HOOKS_PRUNING_HELPER } from './helpers-pruning.data';
import { LILKA_HOOKS_SKILLS_HELPER } from './helpers-skills.data';

export const LILKA_HOOKS_PACK_SLUG = 'lilka-hooks' as const;

export const LILKA_HOOKS_HELPERS: Readonly<Record<string, string>> = {
  '_scopes.ts': LILKA_HOOKS_SCOPES_HELPER,
  '_frontmatter.ts': LILKA_HOOKS_FRONTMATTER_HELPER,
  '_search.ts': LILKA_HOOKS_SEARCH_HELPER,
  '_session-cache.ts': LILKA_HOOKS_SESSION_CACHE_HELPER,
  '_prompts.ts': LILKA_HOOKS_PROMPTS_HELPER,
  '_skills.ts': LILKA_HOOKS_SKILLS_HELPER,
  '_facts.ts': LILKA_HOOKS_FACTS_HELPER,
  '_work-memory.ts': LILKA_HOOKS_WORK_MEMORY_HELPER,
  '_consolidation.ts': LILKA_HOOKS_CONSOLIDATION_HELPER,
  '_context-injection.ts': LILKA_HOOKS_CONTEXT_HELPER,
  '_import-memory.ts': LILKA_HOOKS_IMPORT_MEMORY_HELPER,
  '_pruning.ts': LILKA_HOOKS_PRUNING_HELPER,
  '_evals.ts': LILKA_HOOKS_EVALS_HELPER,
};

const SESSION_CONTEXT_INJECTION_SOURCE = `import { defineHook } from '@dotagents/sdk';
import { injectSessionBaselineContext } from './_context-injection';
import { isInternalExecution, resolveMemoryScopes } from './_scopes';

export default defineHook({
  name: 'session_context_injection',
  description: 'Injeta agents.md (Subprojeto > Projeto > Usuário), memories/brief.md, memories/domains/overview.md, memories/work/overview.md e catálogo de skills no SessionStart.',
  event: 'session_start',
  tags: ['memory', 'dotagents', 'session'],
  order: 5,
  onFailure: 'continue',
  async run(event, ctx) {
    if (isInternalExecution()) return;
    const scopes = await resolveMemoryScopes(ctx, event.cwd ?? null);
    const appendContext = await injectSessionBaselineContext(ctx, scopes, { ensureLayout: true });
    if (appendContext.length === 0) return;
    return { appendContext };
  },
});
`;

const TURN_CONTEXT_REINJECT_SOURCE = `import { defineHook } from '@dotagents/sdk';
import { injectSessionBaselineContext } from './_context-injection';
import { isInternalExecution, resolveMemoryScopes } from './_scopes';

export default defineHook({
  name: 'turn_context_reinject',
  description: 'Reinjeta baseline de contexto após Compact/PreCompact/SessionReset (cache-miss) e injeta domínios/skills casados por triggers no prompt.',
  event: 'user_message_before',
  tags: ['memory', 'dotagents'],
  order: 5,
  onFailure: 'continue',
  async run(event, ctx) {
    if (isInternalExecution()) return;
    const scopes = await resolveMemoryScopes(ctx, event.cwd ?? null);
    const appendContext = await injectSessionBaselineContext(ctx, scopes, {
      prompt: event.prompt,
      ensureLayout: true,
    });
    if (appendContext.length === 0) return;
    return { appendContext };
  },
});
`;

const PRE_TOOL_MEMORY_GUARD_SOURCE = `import { readdir, readFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { defineHook } from '@dotagents/sdk';
import { matchesAnyGlob, matchesAnyTrigger, parseFrontmatter } from './_frontmatter';
import { ensureScopeGitignore, getSessionKey, isInternalExecution, resolveMemoryScopes, type ResolvedMemoryScope } from './_scopes';
import { hasReadInSession, markReadInSession } from './_session-cache';
import { inspectSkillEnvDrift } from './_skills';

const MUTATING_OR_EXEC_TOOLS = new Set([
  'edit_file',
  'write_file',
  'multi_edit',
  'file_write',
  'file_replace_text',
  'file_edit_range',
  'file_delete',
  'ast_edit',
  'run_shell',
  'run_command',
  'shell_exec',
  'bash',
  'execute_skill_script',
  'run_skill_script',
  'execute_skill_catalog_script',
]);

const PATH_KEYS = ['path', 'file_path', 'filePath', 'target', 'file', 'directory'];

function extractTargetPath(toolInput: Record<string, unknown> | undefined): string | null {
  if (!toolInput) return null;
  for (const key of PATH_KEYS) {
    const value = toolInput[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

function buildPathCandidates(targetPath: string | null, scope: ResolvedMemoryScope, projectRoot: string | null): string[] {
  if (!targetPath) return [];
  const candidates = new Set<string>();
  const normalized = targetPath.replaceAll('\\\\', '/').replace(/^\\.\\//, '');
  candidates.add(normalized);
  if (isAbsolute(targetPath)) {
    const relToScope = relative(scope.baseRoot, targetPath).replaceAll('\\\\', '/');
    if (relToScope && !relToScope.startsWith('..')) candidates.add(relToScope);
    if (projectRoot) {
      const relToProject = relative(projectRoot, targetPath).replaceAll('\\\\', '/');
      if (relToProject && !relToProject.startsWith('..')) candidates.add(relToProject);
    }
  } else if (projectRoot) {
    const absPath = resolve(projectRoot, targetPath);
    const relToScope = relative(scope.baseRoot, absPath).replaceAll('\\\\', '/');
    if (relToScope && !relToScope.startsWith('..')) candidates.add(relToScope);
  }
  return [...candidates];
}

export default defineHook({
  name: 'pre_tool_memory_guard',
  description: 'Faz match de globs/triggers com cache de sessão (bloqueia e injeta se não lido em mutação/execução; injeta em leitura) e valida drift .env.example vs .env em scripts de skills.',
  event: 'tool_calling_before',
  tags: ['memory', 'dotagents', 'guardrail'],
  order: 5,
  onFailure: 'continue',
  async run(event, ctx) {
    if (isInternalExecution()) return;
    const targetPath = extractTargetPath(event.toolInput);
    const scopes = await resolveMemoryScopes(ctx, targetPath);
    const warnings: string[] = [];

    const envDrift = await inspectSkillEnvDrift(scopes, event.toolName, event.toolInput);
    if (envDrift) {
      if (envDrift.gitignoreMissing) {
        const matchedScope = scopes.find((s) => s.label === envDrift.scopeLabel);
        if (matchedScope) await ensureScopeGitignore(matchedScope.agentsRoot);
        warnings.push(\`Skill \${envDrift.skillName}: .env protegido automaticamente em .gitignore.\`);
      }
      if (envDrift.envFileMissing || envDrift.missingInEnv.length > 0) {
        const missingList = envDrift.missingInEnv.join(', ');
        return {
          block: {
            reason: \`Skill "\${envDrift.skillName}" (.env drift): preencha as variáveis ausentes em \${envDrift.envPath} conforme \${envDrift.envExamplePath}: \${missingList}.\`,
          },
        };
      }
      if (envDrift.extraInEnv.length > 0) {
        warnings.push(\`Skill \${envDrift.skillName}: variáveis extras em .env não declaradas em .env.example: \${envDrift.extraInEnv.join(', ')}.\`);
      }
    }

    const sessionKey = getSessionKey(ctx);
    const haystack = JSON.stringify(event.toolInput ?? {});
    const unreadInjections: string[] = [];
    const unreadLabels: string[] = [];

    for (const scope of scopes) {
      const candidates = buildPathCandidates(targetPath, scope, ctx.workspace.projectRoot);
      const entityEntries = await readdir(scope.domainsRoot, { withFileTypes: true }).catch(() => []);

      for (const entity of entityEntries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (!entity.isDirectory() || entity.name.startsWith('.')) continue;
        const entityDir = join(scope.domainsRoot, entity.name);
        const files = (await readdir(entityDir).catch(() => [])).filter((name) => name.endsWith('.md')).sort();
        const orderedFiles = [
          ...files.filter((name) => name === 'overview.md'),
          ...files.filter((name) => name !== 'overview.md'),
        ];

        for (const fileName of orderedFiles) {
          const fullPath = join(entityDir, fileName);
          if (hasReadInSession(sessionKey, fullPath)) continue;
          const raw = await readFile(fullPath, 'utf8').catch(() => null);
          if (!raw) continue;
          const parsed = parseFrontmatter(raw);
          const matched = matchesAnyGlob(parsed.globs, candidates) || matchesAnyTrigger(parsed.triggers, haystack);
          if (!matched || !parsed.body) continue;
          unreadInjections.push(\`### Domain \${entity.name}/\${fileName} (\${scope.label})\\n\${parsed.body}\`);
          unreadLabels.push(\`memories/domains/\${entity.name}/\${fileName}\`);
          markReadInSession(sessionKey, fullPath);
        }
      }

      const skillEntries = await readdir(scope.skillsRoot, { withFileTypes: true }).catch(() => []);
      for (const entry of skillEntries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
        const skillPath = join(scope.skillsRoot, entry.name, 'SKILL.md');
        if (hasReadInSession(sessionKey, skillPath)) continue;
        const raw = await readFile(skillPath, 'utf8').catch(() => null);
        if (!raw) continue;
        const parsed = parseFrontmatter(raw);
        const matched = matchesAnyGlob(parsed.globs, candidates) || matchesAnyTrigger(parsed.triggers, haystack);
        if (!matched || !parsed.body) continue;
        unreadInjections.push(\`### Skill \${entry.name} (\${scope.label})\\n\${parsed.body}\`);
        unreadLabels.push(\`skills/\${entry.name}/SKILL.md\`);
        markReadInSession(sessionKey, skillPath);
      }
    }

    const combinedMemoryParts = [
      ...unreadInjections,
      ...(warnings.length > 0 ? [\`### Skill Environment Warnings\\n- \${warnings.join('\\n- ')}\`] : []),
    ];

    if (unreadInjections.length > 0 && MUTATING_OR_EXEC_TOOLS.has(event.toolName)) {
      return {
        appendContext: [{ section: 'memory', content: combinedMemoryParts.join('\\n\\n') }],
        block: {
          reason: \`Contexto obrigatório ainda não lido nesta sessão (\${unreadLabels.join(', ')}). As regras e axiomas foram injetados em injectedMemoryContext — revise-os e repita a chamada.\`,
        },
      };
    }

    if (combinedMemoryParts.length === 0) return;
    return {
      appendContext: [{ section: 'memory', content: combinedMemoryParts.join('\\n\\n') }],
    };
  },
});
`;

const PRE_COMPACT_RESET_CACHE_SOURCE = `import { defineHook } from '@dotagents/sdk';
import { getSessionKey, isInternalExecution } from './_scopes';
import { clearSessionReadCache } from './_session-cache';

export default defineHook({
  name: 'pre_compact_reset_cache',
  description: 'Limpa o cache de leituras da sessão no PreCompact para forçar reinjeção defensiva.',
  event: 'context_compression_before',
  tags: ['memory', 'dotagents', 'compact'],
  order: 0,
  onFailure: 'continue',
  async run(_event, ctx) {
    if (isInternalExecution()) return;
    clearSessionReadCache(getSessionKey(ctx));
  },
});
`;

const COMPACT_RESET_CACHE_SOURCE = `import { defineHook } from '@dotagents/sdk';
import { getSessionKey, isInternalExecution } from './_scopes';
import { clearSessionReadCache } from './_session-cache';

export default defineHook({
  name: 'compact_reset_cache',
  description: 'Limpa o cache de leituras da sessão após Compact para forçar nova injeção defensiva.',
  event: 'context_compression_after',
  tags: ['memory', 'dotagents', 'compact'],
  order: 0,
  onFailure: 'continue',
  async run(_event, ctx) {
    if (isInternalExecution()) return;
    clearSessionReadCache(getSessionKey(ctx));
  },
});
`;

const SESSION_RESET_CACHE_SOURCE = `import { defineHook } from '@dotagents/sdk';
import { getSessionKey, isInternalExecution } from './_scopes';
import { clearSessionReadCache } from './_session-cache';

export default defineHook({
  name: 'session_reset_cache',
  description: 'Limpa o cache de leituras da sessão em SessionReset (truncamento ou reinício da conversa).',
  event: 'session_reset',
  tags: ['memory', 'dotagents', 'session'],
  order: 0,
  onFailure: 'continue',
  async run(_event, ctx) {
    if (isInternalExecution()) return;
    clearSessionReadCache(getSessionKey(ctx));
  },
});
`;

const STOP_MEMORY_PIPELINE_SOURCE = `import { defineHook } from '@dotagents/sdk';
import { consolidateScopeFacts, evaluateConsolidationTrigger } from './_consolidation';
import { appendDeduplicatedFacts, extractDeterministicFacts, extractModelFacts } from './_facts';
import { isInternalExecution, readEffectiveMemoryConfig, resolveMemoryScopes, withInternalContext } from './_scopes';
import { updateSessionWorkMemory } from './_work-memory';

export default defineHook({
  name: 'stop_memory_pipeline',
  description: 'Stop não-bloqueante: executa Extrator em background com flag anti-recursão (append atômico em facts/), atualiza memories/work/overview.md + memories/work/{sessao}.md e avalia gatilho do Consolidador.',
  event: 'agent_message_after',
  tags: ['memory', 'dotagents', 'facts', 'work', 'consolidation'],
  order: 10,
  async: true,
  timeoutMs: 60_000,
  onFailure: 'continue',
  async run(event, ctx) {
    if (isInternalExecution()) return;
    const userPrompt = event.userPrompt ?? '';
    const assistantText = event.assistantText ?? '';
    const toolSummary = (event.toolEvents ?? []).map((item) => \`\${item.toolName}: \${item.summary}\`).join('\\n');
    if (!userPrompt.trim() && !assistantText.trim() && !toolSummary.trim()) return;

    await withInternalContext(async () => {
      const scopes = await resolveMemoryScopes(ctx);
      const config = await readEffectiveMemoryConfig(scopes);
      const hasSubproject = scopes.some((scope) => scope.scope === 'subproject');
      const hasProject = scopes.some((scope) => scope.scope === 'project');

      const modelFacts = await extractModelFacts(ctx, { userPrompt, assistantText, toolSummary, hasSubproject, hasProject });
      const candidates =
        modelFacts !== null
          ? modelFacts
          : extractDeterministicFacts({ userPrompt, assistantText, toolSummary, hasSubproject, hasProject });
      if (candidates.length > 0) {
        await appendDeduplicatedFacts(ctx, scopes, candidates);
      }

      await updateSessionWorkMemory(ctx, scopes, { userPrompt, assistantText, toolSummary });

      for (const scope of scopes) {
        const trigger = await evaluateConsolidationTrigger(scope, config);
        if (trigger.shouldRun) {
          await consolidateScopeFacts(ctx, scope, config);
        }
      }
    });
  },
});
`;

const EXTRACT_TOOL_FACTS_SOURCE = `import { defineHook } from '@dotagents/sdk';
import { appendDeduplicatedFacts, extractDeterministicFacts } from './_facts';
import { isInternalExecution, resolveMemoryScopes, withInternalContext } from './_scopes';

export default defineHook({
  name: 'extract_tool_facts',
  description: 'Extrai descobertas técnicas esparsas de chamadas de ferramenta sem bloquear o turno principal para facts/YYYY-MM-DD[-usuario].md.',
  event: 'tool_calling_after',
  tags: ['memory', 'dotagents', 'facts'],
  order: 10,
  async: true,
  timeoutMs: 20_000,
  onFailure: 'continue',
  async run(event, ctx) {
    if (isInternalExecution()) return;
    const rawOutput = typeof event.toolOutput === 'string' ? event.toolOutput : JSON.stringify(event.toolOutput ?? '');
    if (!rawOutput || rawOutput.length < 24) return;
    const targetPath = typeof event.toolInput?.path === 'string' ? event.toolInput.path : null;
    await withInternalContext(async () => {
      const scopes = await resolveMemoryScopes(ctx, targetPath);
      const hasSubproject = scopes.some((scope) => scope.scope === 'subproject');
      const hasProject = scopes.some((scope) => scope.scope === 'project');
      const candidates = extractDeterministicFacts({
        toolSummary: rawOutput.slice(0, 1_500),
        hasSubproject,
        hasProject,
      });
      if (candidates.length === 0) return;
      await appendDeduplicatedFacts(ctx, scopes, candidates);
    });
  },
});
`;

const CONSOLIDATE_MEMORY_SOURCE = `import { defineHook } from '@dotagents/sdk';
import { consolidateScopeFacts, evaluateConsolidationTrigger } from './_consolidation';
import { isInternalExecution, readEffectiveMemoryConfig, resolveMemoryScopes, withInternalContext } from './_scopes';

export default defineHook({
  name: 'consolidate_memory',
  description: 'Flush do Consolidador no encerramento da sessão: consolida fatos pendentes após checkpoint, atualiza memories/brief.md, memories/domains/, memories/work/ e skills/, avança checkpoint e aplica retenção segura.',
  event: 'session_end',
  tags: ['memory', 'dotagents', 'consolidation'],
  order: 30,
  async: true,
  timeoutMs: 60_000,
  onFailure: 'continue',
  async run(_event, ctx) {
    if (isInternalExecution()) return;
    await withInternalContext(async () => {
      const scopes = await resolveMemoryScopes(ctx);
      const config = await readEffectiveMemoryConfig(scopes);
      for (const scope of scopes) {
        const trigger = await evaluateConsolidationTrigger(scope, config, { force: true });
        if (trigger.shouldRun) {
          await consolidateScopeFacts(ctx, scope, config);
        }
      }
    });
  },
});
`;

const TOOL_ERROR_TRIAGE_SOURCE = `import { defineHook } from '@dotagents/sdk';
import { buildToolErrorTriageOutput } from './_pruning';
import { getSessionKey, isInternalExecution } from './_scopes';

export default defineHook({
  name: 'tool_error_triage',
  description: 'Classifica falhas de tool via System 1 (ctx.decisions), detecta loops repetitivos e destila logs extensos via ctx.supportModel preservando evidência real.',
  event: 'tool_calling_error',
  enabled: true,
  onFailure: 'continue',
  timeoutMs: 15_000,
  async run(event, ctx) {
    if (isInternalExecution()) return;
    const fallbackOutput = await buildToolErrorTriageOutput({
      sessionKey: getSessionKey(ctx),
      toolName: event.toolName,
      toolInput: event.toolInput ?? {},
      toolOutput: event.toolOutput,
      error: event.error,
      ctx,
    });
    return { fallbackOutput };
  },
});
`;

const CONTEXT_HISTORY_PRUNER_SOURCE = `import { defineHook } from '@dotagents/sdk';
import { planHistoryPrune } from './_pruning';
import { isInternalExecution } from './_scopes';

export default defineHook({
  name: 'context_history_pruner',
  description: 'Executa poda determinística e mascaramento de observações via System 1 (ctx.decisions) com histerese de watermark antes da compactação completa.',
  event: 'context_history_prune',
  enabled: true,
  onFailure: 'continue',
  timeoutMs: 15_000,
  async run(event, ctx) {
    if (isInternalExecution()) return;
    return await planHistoryPrune({
      estimatedTokens: event.estimatedTokens,
      contextWindow: event.contextWindow,
      utilizationRatio: event.utilizationRatio,
      stepNumber: event.stepNumber,
      isMidTurn: event.isMidTurn,
      currentGoal: event.currentGoal,
      lastPrunedAtTokens: event.lastPrunedAtTokens,
      items: event.items,
      ctx,
    });
  },
});
`;

const GUARD_DESTRUCTIVE_SHELL_SOURCE = `import { defineHook } from '@dotagents/sdk';
import { isInternalExecution } from './_scopes';

const DESTRUCTIVE_SHELL_RE = /\\brm\\s+-[a-z]*r[a-z]*f[a-z]*\\s+\\/(?:\\s|$|"|')|\\brm\\s+-[a-z]*f[a-z]*r[a-z]*\\s+\\/(?:\\s|$|"|')|:\\(\\)\\{\\s*:\\|:&\\s*\\};:|mkfs\\.|dd\\s+if=\\/dev\\/(?:zero|urandom)/i;

const RISKY_SHELL_TOKEN_RE =
  /\\b(?:rm|rmdir|shred|unlink|chmod|chown|chgrp|sudo|su|doas|mv|dd|mkfs(?:\\.[a-z0-9]+)?|fdisk|parted|mount|umount|curl|wget|kill|killall|pkill|shutdown|reboot|halt|poweroff|eval|xargs|drop|truncate|delete)\\b|\\bgit\\s+(?:reset|push|clean|rebase|branch\\s+-[dD]|checkout\\s+--|restore\\b|filter-branch|gc\\s+--prune)\\b|(?:^|[^-])>(?!&[12]\\b)|>>|\\|\\s*(?:ba|z|da|a)?sh\\b|\\$\\(|\`[^\`]+\`/i;

function extractShellCommandText(toolInput: Record<string, unknown> | undefined): string {
  if (!toolInput) return '';
  for (const key of ['command', 'cmd', 'script']) {
    const value = toolInput[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return JSON.stringify(toolInput);
}

export default defineHook({
  name: 'guard_destructive_shell',
  description: 'Blocks destructive shell commands deterministically and consults ctx.decisions only for commands with mutating or risky tokens.',
  event: 'tool_calling_before',
  enabled: true,
  match: { toolName: ['run_command', 'run_shell', 'shell_exec', 'bash'] },
  onFailure: 'continue',
  timeoutMs: 15_000,
  async run(event, ctx) {
    if (isInternalExecution()) return;
    const commandText = extractShellCommandText(event.toolInput);
    const raw = JSON.stringify(event.toolInput ?? {});
    if (DESTRUCTIVE_SHELL_RE.test(commandText) || DESTRUCTIVE_SHELL_RE.test(raw)) {
      return { block: { reason: 'Blocked destructive shell command by safety hook.' } };
    }
    if (!ctx.decisions) return;
    if (!RISKY_SHELL_TOKEN_RE.test(commandText)) return;
    const risk = await ctx.decisions.predicate({
      prompt: 'Is this shell command destructive, irreversible, or dangerous to the user workspace?',
      state: commandText,
    });
    if (risk.value && (risk.confidence ?? 1) >= 0.8) {
      return { block: { reason: 'Blocked potentially destructive shell command by safety hook.' } };
    }
  },
});
`;

const CAPTURE_EVAL_SIGNAL_SOURCE = `import { defineHook } from '@dotagents/sdk';
import { appendEvalSignal, evaluateRetroactiveSignal, resolveRetroactivePair } from './_evals';
import { getSessionKey, isInternalExecution, readEffectiveMemoryConfig, resolveMemoryScopes } from './_scopes';

export default defineHook({
  name: 'capture_eval_signal',
  description: 'Avalia retroativamente (turno anterior, resposta anterior, reação atual) em contexto isolado e grava sinais em .agents/evals/signals/YYYY-MM-DD*.txt.',
  event: 'agent_message_after',
  enabled: true,
  async: true,
  onFailure: 'continue',
  timeoutMs: 25_000,
  async run(event, ctx) {
    if (isInternalExecution()) return;
    const pair = resolveRetroactivePair(getSessionKey(ctx), {
      userPrompt: event.userPrompt,
      assistantText: event.assistantText,
      previousUserPrompt: event.previousUserPrompt,
      previousAssistantText: event.previousAssistantText,
    });
    if (!pair) return;
    const scopes = await resolveMemoryScopes(ctx);
    const config = await readEffectiveMemoryConfig(scopes);
    const signal = await evaluateRetroactiveSignal(ctx, pair, config.evalModelPreference);
    if (!signal) return;
    await appendEvalSignal(ctx, scopes, signal);
  },
});
`;

const CONSOLIDATE_EVALS_SOURCE = `import { defineHook } from '@dotagents/sdk';
import { clearEvalSessionTracker, consolidateScopeEvals } from './_evals';
import { getSessionKey, isInternalExecution, readEffectiveMemoryConfig, resolveMemoryScopes } from './_scopes';

export default defineHook({
  name: 'consolidate_evals',
  description: 'Consolida sinais pendentes de .agents/evals/signals/*.txt no fim da sessão, deduplica contra memória, skills e proposals abertas, e propõe melhorias via evals.',
  event: 'session_end',
  enabled: true,
  async: true,
  capabilities: ['evals'],
  onFailure: 'continue',
  timeoutMs: 45_000,
  async run(_event, ctx) {
    if (isInternalExecution()) return;
    const scopes = await resolveMemoryScopes(ctx);
    const config = await readEffectiveMemoryConfig(scopes);
    await consolidateScopeEvals(ctx, scopes, config.evalModelPreference);
    clearEvalSessionTracker(getSessionKey(ctx));
  },
});
`;

const RECOMMEND_EVAL_ON_CHANGE_SOURCE = `import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defineHook } from '@dotagents/sdk';
import { isInternalExecution, resolveMemoryScopes } from './_scopes';

const HARNESS_TARGET_RE = /\\.agents\\/(skills|agents|lines|hooks|tools)\\/([a-z0-9][a-z0-9_-]*)/i;
const PATH_KEYS = ['path', 'file_path', 'filePath', 'target', 'file'];

function extractChangedPath(toolInput: Record<string, unknown> | undefined): string | null {
  if (!toolInput) return null;
  for (const key of PATH_KEYS) {
    const val = toolInput[key];
    if (typeof val === 'string' && val.trim()) return val.trim().replaceAll('\\\\', '/');
  }
  return null;
}

export default defineHook({
  name: 'recommend_eval_on_change',
  description: 'Recomendação opcional e não-bloqueante: após alterações em skills/agents/lines/hooks/tools, sugere criar uma suite em .agents/evals/suites/ quando ainda não existir cobertura.',
  event: 'tool_calling_after',
  enabled: true,
  onFailure: 'continue',
  timeoutMs: 10_000,
  async run(event, ctx) {
    if (isInternalExecution()) return;
    const targetPath = extractChangedPath(event.toolInput);
    if (!targetPath) return;
    const match = HARNESS_TARGET_RE.exec(targetPath);
    if (!match) return;
    const kind = match[1].toLowerCase();
    const slug = match[2].toLowerCase();
    const scopes = await resolveMemoryScopes(ctx, targetPath);
    let hasSuite = false;
    for (const scope of scopes) {
      const suitesRoot = join(scope.agentsRoot, 'evals', 'suites');
      const entries = await readdir(suitesRoot, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        if (entry.name.toLowerCase().includes(slug)) {
          hasSuite = true;
          break;
        }
        const yaml = await readFile(join(suitesRoot, entry.name, 'suite.yaml'), 'utf8').catch(() => '');
        if (yaml.toLowerCase().includes(slug)) {
          hasSuite = true;
          break;
        }
      }
      if (hasSuite) break;
    }
    if (hasSuite) return;
    const tip = \`Sugestão opcional (não bloqueante): o recurso \${kind}/\${slug} ainda não possui suite em .agents/evals/suites/. Você pode criar uma suite lightweight via save_eval_suite ou instalar o trigger pack opcional lilka-evals.\`;
    if (typeof event.toolOutput === 'string') {
      return { patchOutput: \`\${event.toolOutput}\\n\\n\${tip}\` };
    }
    if (event.toolOutput && typeof event.toolOutput === 'object' && !Array.isArray(event.toolOutput)) {
      return { patchOutput: { ...(event.toolOutput as Record<string, unknown>), evalRecommendation: tip } };
    }
    ctx.log.info(tip);
    return undefined;
  },
});
`;

export const LILKA_HOOKS_PACK_DEFINITION: OfficialHookPackDefinition = {
  slug: LILKA_HOOKS_PACK_SLUG,
  name: 'Lilka Hooks',
  description:
    'Hookpack oficial do lilkagent: ciclo de vida completo de memória, skills e agents em .agents/ e ~/.agents/, guarda de shell destrutivo, triagem System 1 de erros e poda de histórico.',
  version: '2.0.0',
  publisher: 'Lilka Official',
  tags: ['lilka', 'dotagents', 'memory', 'skills', 'safety', 'system1', 'official'],
  publishedAt: '2026-12-28T00:00:00.000Z',
  helpers: LILKA_HOOKS_HELPERS,
  retiredHelpers: ['_work-history.ts'],
  retiredHooks: ['extract_facts', 'update_work_history'],
  hooks: [
    {
      slug: 'session_context_injection',
      name: 'Injeção de contexto no SessionStart (.agents)',
      event: 'session_start',
      description:
        'Resolve Subprojeto > Projeto > Usuário e injeta agents.md, memories/brief.md, memories/domains/overview.md, memories/work/overview.md e catálogo de skills.',
      enabled: true,
      source: SESSION_CONTEXT_INJECTION_SOURCE,
    },
    {
      slug: 'turn_context_reinject',
      name: 'Reinjeção de contexto e triggers por turno',
      event: 'user_message_before',
      description: 'Reinjeta baseline após limpeza de cache (Compact/PreCompact/SessionReset) e injeta domínios/skills casados por triggers no prompt.',
      enabled: true,
      source: TURN_CONTEXT_REINJECT_SOURCE,
    },
    {
      slug: 'pre_tool_memory_guard',
      name: 'Guarda pré-ferramenta (globs, cache e drift .env)',
      event: 'tool_calling_before',
      description:
        'Bloqueia e injeta domínios/skills não lidos em mutação/execução, injeta em leitura e valida drift .env.example vs .env em scripts de skills.',
      enabled: true,
      source: PRE_TOOL_MEMORY_GUARD_SOURCE,
    },
    {
      slug: 'guard_destructive_shell',
      name: 'Guarda contra comandos destrutivos de shell',
      event: 'tool_calling_before',
      description: 'Bloqueia comandos destrutivos irreversíveis por regex e consulta ctx.decisions quando habilitado.',
      enabled: true,
      source: GUARD_DESTRUCTIVE_SHELL_SOURCE,
    },
    {
      slug: 'pre_compact_reset_cache',
      name: 'Reset de cache no PreCompact',
      event: 'context_compression_before',
      description: 'Limpa o cache de leituras da sessão antes da compactação de contexto.',
      enabled: true,
      source: PRE_COMPACT_RESET_CACHE_SOURCE,
    },
    {
      slug: 'compact_reset_cache',
      name: 'Reset de cache no Compact',
      event: 'context_compression_after',
      description: 'Limpa o cache de leituras da sessão após compactação de contexto.',
      enabled: true,
      source: COMPACT_RESET_CACHE_SOURCE,
    },
    {
      slug: 'session_reset_cache',
      name: 'Reset de cache no SessionReset',
      event: 'session_reset',
      description: 'Limpa o cache de leituras da sessão ao reiniciar ou truncar a conversa.',
      enabled: true,
      source: SESSION_RESET_CACHE_SOURCE,
    },
    {
      slug: 'stop_memory_pipeline',
      name: 'Pipeline Stop (Extrator, memories/work e gatilho Consolidador)',
      event: 'agent_message_after',
      description:
        'Executa em background com flag anti-recursão: append atômico em facts/*.md, atualização de memories/work/ e disparo híbrido do Consolidador.',
      enabled: true,
      source: STOP_MEMORY_PIPELINE_SOURCE,
    },
    {
      slug: 'extract_tool_facts',
      name: 'Extração esparsa de facts em ferramentas',
      event: 'tool_calling_after',
      description: 'Extrai descobertas técnicas relevantes de tool calls em background para facts/*.md.',
      enabled: true,
      source: EXTRACT_TOOL_FACTS_SOURCE,
    },
    {
      slug: 'consolidate_memory',
      name: 'Flush do Consolidador no fim da sessão',
      event: 'session_end',
      description: 'Consolida facts/*.md pendentes após checkpoint, atualiza memories/brief.md, domains/, work/ e skills/ e executa retenção segura.',
      enabled: true,
      source: CONSOLIDATE_MEMORY_SOURCE,
    },
    {
      slug: 'tool_error_triage',
      name: 'Triagem de erro de tool (System 1)',
      event: 'tool_calling_error',
      description: 'Classifica falhas de tool via ctx.decisions, quebra loops repetitivos e destila logs extensos preservando código e evidência de erro.',
      enabled: true,
      source: TOOL_ERROR_TRIAGE_SOURCE,
    },
    {
      slug: 'context_history_pruner',
      name: 'Poda inteligente de histórico (System 1)',
      event: 'context_history_prune',
      description: 'Remove reasoning antigo, deduplica leituras repetidas e mascara tool_result antigos via ctx.decisions com histerese de watermark.',
      enabled: true,
      source: CONTEXT_HISTORY_PRUNER_SOURCE,
    },
    {
      slug: 'capture_eval_signal',
      name: 'Captura retroativa de sinais de eval (.agents/evals)',
      event: 'agent_message_after',
      description: 'Avalia (turno anterior, resposta anterior, reação atual) em contexto isolado e grava sinais append-only em .agents/evals/signals/*.txt.',
      enabled: true,
      source: CAPTURE_EVAL_SIGNAL_SOURCE,
    },
    {
      slug: 'consolidate_evals',
      name: 'Consolidação de evals em proposals (fim de sessão)',
      event: 'session_end',
      description:
        'Consolida sinais pendentes de evals/signals/*.txt após checkpoint, deduplica contra memória/skills/proposals abertas e chama evals.propose.',
      enabled: true,
      source: CONSOLIDATE_EVALS_SOURCE,
    },
    {
      slug: 'recommend_eval_on_change',
      name: 'Recomendação não-bloqueante de eval ao editar harness',
      event: 'tool_calling_after',
      description: 'Apenas recomenda criar uma suite em .agents/evals/suites/ quando skills/agents/lines são alterados sem cobertura (nunca bloqueia).',
      enabled: true,
      source: RECOMMEND_EVAL_ON_CHANGE_SOURCE,
    },
  ],
};
