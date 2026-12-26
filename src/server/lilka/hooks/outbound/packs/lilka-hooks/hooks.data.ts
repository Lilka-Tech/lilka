import type { OfficialHookPackDefinition } from '../../catalog/official-hook-packs.catalog';
import { LILKA_HOOKS_FRONTMATTER_HELPER, LILKA_HOOKS_SCOPES_HELPER, LILKA_HOOKS_SEARCH_HELPER, LILKA_HOOKS_SESSION_CACHE_HELPER } from './helpers-core.data';
import { LILKA_HOOKS_EVALS_HELPER } from './helpers-evals.data';
import {
  LILKA_HOOKS_CONSOLIDATION_HELPER,
  LILKA_HOOKS_FACTS_HELPER,
  LILKA_HOOKS_IMPORT_MEMORY_HELPER,
  LILKA_HOOKS_WORK_HISTORY_HELPER,
} from './helpers-memory.data';
import { LILKA_HOOKS_PRUNING_HELPER } from './helpers-pruning.data';

export const LILKA_HOOKS_PACK_SLUG = 'lilka-hooks' as const;

export const LILKA_HOOKS_HELPERS: Readonly<Record<string, string>> = {
  '_scopes.ts': LILKA_HOOKS_SCOPES_HELPER,
  '_frontmatter.ts': LILKA_HOOKS_FRONTMATTER_HELPER,
  '_search.ts': LILKA_HOOKS_SEARCH_HELPER,
  '_session-cache.ts': LILKA_HOOKS_SESSION_CACHE_HELPER,
  '_facts.ts': LILKA_HOOKS_FACTS_HELPER,
  '_work-history.ts': LILKA_HOOKS_WORK_HISTORY_HELPER,
  '_consolidation.ts': LILKA_HOOKS_CONSOLIDATION_HELPER,
  '_import-memory.ts': LILKA_HOOKS_IMPORT_MEMORY_HELPER,
  '_pruning.ts': LILKA_HOOKS_PRUNING_HELPER,
  '_evals.ts': LILKA_HOOKS_EVALS_HELPER,
};

const SESSION_CONTEXT_INJECTION_SOURCE = `import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defineHook } from '@dotagents/sdk';
import { collectActiveSkillCatalog } from './_consolidation';
import { matchesAnyTrigger, parseFrontmatter } from './_frontmatter';
import { getScopeMemoryRoots, getSessionKey, isInternalExecution, resolveMemoryScopes } from './_scopes';
import { hasReadInSession, markReadInSession } from './_session-cache';

const PRECEDENCE_HEADER = [
  '## Scope Precedence (.agents)',
  '- Technical, architecture, domain, and codebase rules: Subproject > Project > User.',
  '- Personal style and communication: User (~/.agents/agents.md) takes precedence unless overridden by explicit repository conventions.',
].join('\\n');

async function readFirstMemoryFile(roots: readonly string[], relParts: readonly string[]): Promise<{ path: string; content: string } | null> {
  for (const root of roots) {
    const candidate = join(root, ...relParts);
    const content = await readFile(candidate, 'utf8').catch(() => null);
    if (content && content.trim()) return { path: candidate, content };
  }
  return null;
}

export default defineHook({
  name: 'session_context_injection',
  description: 'Injects agents.md with scope precedence, BRIEF.md, domains/overview.md, active skills catalog, and prompt-matched triggers at session start.',
  event: 'user_message_before',
  tags: ['memory', 'dotagents'],
  order: 5,
  onFailure: 'continue',
  async run(event, ctx) {
    if (isInternalExecution()) return;
    const scopes = await resolveMemoryScopes(ctx, event.cwd ?? null);
    const sessionKey = getSessionKey(ctx);
    const instructionsParts: string[] = [];
    const memoryParts: string[] = [];

    const headerKey = 'header:precedence';
    if (!hasReadInSession(sessionKey, headerKey)) {
      instructionsParts.push(PRECEDENCE_HEADER);
      markReadInSession(sessionKey, headerKey);
    }

    for (const scope of scopes) {
      const memoryRoots = getScopeMemoryRoots(scope);
      const agentsPath = join(scope.agentsRoot, 'agents.md');
      if (!hasReadInSession(sessionKey, agentsPath)) {
        const agentsContent = await readFile(agentsPath, 'utf8').catch(() => null);
        if (agentsContent && agentsContent.trim()) {
          instructionsParts.push(\`### agents.md (\${scope.label})\\n\${agentsContent.trim()}\`);
          markReadInSession(sessionKey, agentsPath);
        }
      }

      const briefKey = \`brief:\${scope.agentsRoot}\`;
      if (!hasReadInSession(sessionKey, briefKey)) {
        const briefFile = await readFirstMemoryFile(memoryRoots, ['BRIEF.md']);
        if (briefFile) {
          memoryParts.push(\`### BRIEF.md (\${scope.label})\\n\${briefFile.content.trim()}\`);
          markReadInSession(sessionKey, briefKey);
        }
      }

      const overviewKey = \`domains-overview:\${scope.agentsRoot}\`;
      if (!hasReadInSession(sessionKey, overviewKey)) {
        const overviewFile = await readFirstMemoryFile(memoryRoots, ['domains', 'overview.md']);
        if (overviewFile) {
          const parsed = parseFrontmatter(overviewFile.content);
          if (parsed.body) {
            memoryParts.push(\`### domains/overview.md (\${scope.label})\\n\${parsed.body}\`);
            markReadInSession(sessionKey, overviewKey);
          }
        }
      }
    }

    const catalogKey = 'catalog:skills';
    if (!hasReadInSession(sessionKey, catalogKey)) {
      const skills = await collectActiveSkillCatalog(scopes);
      if (skills.length > 0) {
        instructionsParts.push([
          '### Active Skills Catalog',
          ...skills.map((skill) => \`- **\${skill.name}** (\${skill.scope}): \${skill.description}\`),
        ].join('\\n'));
        markReadInSession(sessionKey, catalogKey);
      }
    }

    if (event.prompt && event.prompt.trim()) {
      for (const scope of scopes) {
        const seenDomainEntries = new Set<string>();
        for (const memoryRoot of getScopeMemoryRoots(scope)) {
          const domainsRoot = join(memoryRoot, 'domains');
          const entityEntries = await readdir(domainsRoot, { withFileTypes: true }).catch(() => []);
          for (const entity of entityEntries.sort((a, b) => a.name.localeCompare(b.name))) {
            if (!entity.isDirectory() || entity.name.startsWith('.')) continue;
            const entityDir = join(domainsRoot, entity.name);
            const mdFiles = (await readdir(entityDir).catch(() => [])).filter((name) => name.endsWith('.md')).sort();
            for (const mdFile of mdFiles) {
              const dedupKey = \`\${entity.name}/\${mdFile}\`;
              if (seenDomainEntries.has(dedupKey)) continue;
              const fullPath = join(entityDir, mdFile);
              if (hasReadInSession(sessionKey, fullPath)) {
                seenDomainEntries.add(dedupKey);
                continue;
              }
              const raw = await readFile(fullPath, 'utf8').catch(() => null);
              if (!raw) continue;
              seenDomainEntries.add(dedupKey);
              const parsed = parseFrontmatter(raw);
              if (matchesAnyTrigger(parsed.triggers, event.prompt) && parsed.body) {
                memoryParts.push(\`### Domain \${entity.name}/\${mdFile} (\${scope.label})\\n\${parsed.body}\`);
                markReadInSession(sessionKey, fullPath);
              }
            }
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
          if (matchesAnyTrigger(parsed.triggers, event.prompt) && parsed.body) {
            memoryParts.push(\`### Skill \${entry.name} (\${scope.label})\\n\${parsed.body}\`);
            markReadInSession(sessionKey, skillPath);
          }
        }
      }
    }

    const appendContext: Array<{ section: 'instructions' | 'memory'; content: string }> = [];
    if (instructionsParts.length > 0) {
      appendContext.push({ section: 'instructions', content: instructionsParts.join('\\n\\n') });
    }
    if (memoryParts.length > 0) {
      appendContext.push({ section: 'memory', content: memoryParts.join('\\n\\n') });
    }
    if (appendContext.length === 0) return;
    return { appendContext };
  },
});
`;

const PRE_TOOL_MEMORY_GUARD_SOURCE = `import { readdir, readFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { defineHook } from '@dotagents/sdk';
import { matchesAnyGlob, matchesAnyTrigger, parseFrontmatter } from './_frontmatter';
import { getScopeMemoryRoots, getSessionKey, isInternalExecution, readEffectiveMemoryConfig, resolveMemoryScopes, type ResolvedMemoryScope } from './_scopes';
import { hasReadInSession, markReadInSession } from './_session-cache';

const CODE_EDIT_TOOLS = new Set(['edit_file', 'write_file', 'multi_edit', 'file_write', 'file_replace_text', 'file_edit_range', 'file_delete']);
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

async function hasFilledWorkDemand(scopes: readonly ResolvedMemoryScope[]): Promise<boolean> {
  const required = ['investigation.md', 'direction.md', 'tasks.md'];
  for (const scope of scopes) {
    if (scope.scope === 'user') continue;
    for (const memoryRoot of getScopeMemoryRoots(scope)) {
      const workRoot = join(memoryRoot, 'work');
      const entries = await readdir(workRoot, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
        const demandDir = join(workRoot, entry.name);
        const checks = await Promise.all(
          required.map((name) =>
            readFile(join(demandDir, name), 'utf8')
              .then((content) => content.trim().length > 0)
              .catch(() => false),
          ),
        );
        if (checks.every(Boolean)) return true;
      }
    }
  }
  return false;
}

export default defineHook({
  name: 'pre_tool_memory_guard',
  description: 'Matches domain and skill globs/triggers in Subproject > Project > User order and enforces optional work/{slug}/ artifacts.',
  event: 'tool_calling_before',
  tags: ['memory', 'dotagents', 'guardrail'],
  order: 5,
  onFailure: 'continue',
  async run(event, ctx) {
    if (isInternalExecution()) return;
    const targetPath = extractTargetPath(event.toolInput);
    const scopes = await resolveMemoryScopes(ctx, targetPath);
    const config = await readEffectiveMemoryConfig(scopes);

    if (CODE_EDIT_TOOLS.has(event.toolName) && config.enforceWorkArtifacts) {
      const normalizedTarget = targetPath ? targetPath.replaceAll('\\\\', '/') : '';
      const isWorkArtifactWrite = Boolean(
        normalizedTarget && (normalizedTarget.includes('.agents/memories/work/') || normalizedTarget.includes('.agents/memory/work/')),
      );
      if (!isWorkArtifactWrite) {
        const filled = await hasFilledWorkDemand(scopes);
        if (!filled) {
          return {
            block: {
              reason:
                'Work artifact enforcement is active: populate investigation.md, direction.md, and tasks.md under .agents/memories/work/{slug}/ before editing code.',
            },
          };
        }
      }
    }

    const sessionKey = getSessionKey(ctx);
    const haystack = JSON.stringify(event.toolInput ?? {});
    const injected: string[] = [];

    for (const scope of scopes) {
      const candidates = buildPathCandidates(targetPath, scope, ctx.workspace.projectRoot);
      const seenDomainFiles = new Set<string>();

      for (const memoryRoot of getScopeMemoryRoots(scope)) {
        const domainsRoot = join(memoryRoot, 'domains');
        const entityEntries = await readdir(domainsRoot, { withFileTypes: true }).catch(() => []);

        for (const entity of entityEntries.sort((a, b) => a.name.localeCompare(b.name))) {
          if (!entity.isDirectory() || entity.name.startsWith('.')) continue;
          const entityDir = join(domainsRoot, entity.name);
          const files = (await readdir(entityDir).catch(() => [])).filter((name) => name.endsWith('.md')).sort();
          const orderedFiles = [
            ...files.filter((name) => name === 'overview.md'),
            ...files.filter((name) => name !== 'overview.md'),
          ];

          for (const fileName of orderedFiles) {
            const dedupKey = \`\${entity.name}/\${fileName}\`;
            if (seenDomainFiles.has(dedupKey)) continue;
            const fullPath = join(entityDir, fileName);
            if (hasReadInSession(sessionKey, fullPath)) {
              seenDomainFiles.add(dedupKey);
              continue;
            }
            const raw = await readFile(fullPath, 'utf8').catch(() => null);
            if (!raw) continue;
            seenDomainFiles.add(dedupKey);
            const parsed = parseFrontmatter(raw);
            const matched = matchesAnyGlob(parsed.globs, candidates) || matchesAnyTrigger(parsed.triggers, haystack);
            if (!matched || !parsed.body) continue;
            injected.push(\`### Domain \${entity.name}/\${fileName} (\${scope.label})\\n\${parsed.body}\`);
            markReadInSession(sessionKey, fullPath);
          }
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
        injected.push(\`### Skill \${entry.name} (\${scope.label})\\n\${parsed.body}\`);
        markReadInSession(sessionKey, skillPath);
      }
    }

    if (injected.length === 0) return;
    return {
      appendContext: [{ section: 'memory', content: injected.join('\\n\\n') }],
    };
  },
});
`;

const COMPACT_RESET_CACHE_SOURCE = `import { defineHook } from '@dotagents/sdk';
import { getSessionKey, isInternalExecution } from './_scopes';
import { clearSessionReadCache } from './_session-cache';

export default defineHook({
  name: 'compact_reset_cache',
  description: 'Limpa o cache de leituras da sessão após compactação de contexto para forçar nova injeção defensiva.',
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

const EXTRACT_FACTS_SOURCE = `import { defineHook } from '@dotagents/sdk';
import { appendDeduplicatedFacts, extractDeterministicFacts, extractModelFacts } from './_facts';
import { isInternalExecution, resolveMemoryScopes } from './_scopes';

export default defineHook({
  name: 'extract_facts',
  description: 'Extrai fatos novos de forma esparsa em background, deduplica contra memória e skills e roteia para facts/*.txt.',
  event: 'agent_message_after',
  tags: ['memory', 'dotagents', 'facts'],
  order: 10,
  async: true,
  timeoutMs: 45_000,
  onFailure: 'continue',
  async run(event, ctx) {
    if (isInternalExecution()) return;
    const userPrompt = event.userPrompt ?? '';
    const assistantText = event.assistantText ?? '';
    const toolSummary = (event.toolEvents ?? []).map((item) => \`\${item.toolName}: \${item.summary}\`).join('\\n');
    if (!userPrompt.trim() && !assistantText.trim() && !toolSummary.trim()) return;

    const scopes = await resolveMemoryScopes(ctx);
    const hasSubproject = scopes.some((scope) => scope.scope === 'subproject');
    const hasProject = scopes.some((scope) => scope.scope === 'project');

    const modelFacts = await extractModelFacts(ctx, { userPrompt, assistantText, toolSummary, hasSubproject, hasProject });
    const candidates =
      modelFacts !== null
        ? modelFacts
        : extractDeterministicFacts({ userPrompt, assistantText, toolSummary, hasSubproject, hasProject });
    if (candidates.length === 0) return;

    await appendDeduplicatedFacts(ctx, scopes, candidates);
  },
});
`;

const EXTRACT_TOOL_FACTS_SOURCE = `import { defineHook } from '@dotagents/sdk';
import { appendDeduplicatedFacts, extractDeterministicFacts } from './_facts';
import { isInternalExecution, resolveMemoryScopes } from './_scopes';

export default defineHook({
  name: 'extract_tool_facts',
  description: 'Extrai descobertas técnicas esparsas de chamadas de ferramenta sem bloquear o turno principal.',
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
  },
});
`;

const UPDATE_WORK_HISTORY_SOURCE = `import { defineHook } from '@dotagents/sdk';
import { isInternalExecution, readEffectiveMemoryConfig, resolveMemoryScopes } from './_scopes';
import { updateScopeWorkHistories } from './_work-history';

export default defineHook({
  name: 'update_work_history',
  description: 'Atualiza memory/work/history.md no escopo ativo e no escopo de usuário ao fim de cada turno respeitando o limite máximo de tamanho.',
  event: 'agent_message_after',
  tags: ['memory', 'dotagents', 'work'],
  order: 20,
  async: true,
  timeoutMs: 20_000,
  onFailure: 'continue',
  async run(event, ctx) {
    if (isInternalExecution()) return;
    const scopes = await resolveMemoryScopes(ctx);
    const config = await readEffectiveMemoryConfig(scopes);
    await updateScopeWorkHistories({
      scopes,
      maxBytes: config.workHistoryMaxBytes,
      conversationId: event.conversationId ?? ctx.session.conversationId,
      userPrompt: event.userPrompt,
      assistantText: event.assistantText,
    });
  },
});
`;

const CONSOLIDATE_MEMORY_SOURCE = `import { defineHook } from '@dotagents/sdk';
import { consolidateScopeFacts } from './_consolidation';
import { isInternalExecution, resolveMemoryScopes } from './_scopes';

export default defineHook({
  name: 'consolidate_memory',
  description: 'Consolida linhas novas de facts/*.txt a partir do checkpoint # consolidated-until, atualiza agents.md/skills/domains e regenera BRIEF.md.',
  event: 'session_end',
  tags: ['memory', 'dotagents', 'consolidation'],
  order: 30,
  async: true,
  timeoutMs: 60_000,
  onFailure: 'continue',
  async run(_event, ctx) {
    if (isInternalExecution()) return;
    const scopes = await resolveMemoryScopes(ctx);
    for (const scope of scopes) {
      await consolidateScopeFacts(ctx, scope);
    }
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
  description: 'Avalia retroativamente (turno anterior, resposta anterior, reação atual) em contexto isolado e grava sinais em .agents/evals/YYYY-MM-DD*.txt.',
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
  description: 'Consolida sinais pendentes de .agents/evals/*.txt no fim da sessão, deduplica contra memória, skills e proposals abertas, e propõe melhorias via improvements.',
  event: 'session_end',
  enabled: true,
  async: true,
  capabilities: ['improvements'],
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

export const LILKA_HOOKS_PACK_DEFINITION: OfficialHookPackDefinition = {
  slug: LILKA_HOOKS_PACK_SLUG,
  name: 'Lilka Hooks',
  description:
    'Hookpack único oficial do lilkagent: ciclo de vida completo de memória .agents, guarda de shell destrutivo, triagem System 1 de erros de tool e poda inteligente de histórico com histerese de KV-cache.',
  version: '1.1.0',
  publisher: 'Lilka Official',
  tags: ['lilka', 'dotagents', 'memory', 'safety', 'system1', 'official'],
  publishedAt: '2026-12-23T00:00:00.000Z',
  helpers: LILKA_HOOKS_HELPERS,
  hooks: [
    {
      slug: 'session_context_injection',
      name: 'Injeção de contexto e precedência (.agents)',
      event: 'user_message_before',
      description: 'Resolve Subprojeto > Projeto > Usuário e injeta agents.md, BRIEF.md, domains/overview.md e catálogo de skills.',
      enabled: true,
      source: SESSION_CONTEXT_INJECTION_SOURCE,
    },
    {
      slug: 'pre_tool_memory_guard',
      name: 'Guarda pré-ferramenta (globs, triggers e work/{slug}/)',
      event: 'tool_calling_before',
      description: 'Injeta domínios e skills por globs/triggers ainda não lidos na sessão e aplica enforcement opcional de work/{slug}/.',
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
      slug: 'compact_reset_cache',
      name: 'Reset de cache em compactação',
      event: 'context_compression_after',
      description: 'Limpa o cache de leituras da sessão em compactação para forçar reinjeção defensiva.',
      enabled: true,
      source: COMPACT_RESET_CACHE_SOURCE,
    },
    {
      slug: 'extract_facts',
      name: 'Extração esparsa de facts no turno',
      event: 'agent_message_after',
      description: 'Extrai fatos novos em background, deduplica contra memória e skills e grava em facts/*.txt.',
      enabled: true,
      source: EXTRACT_FACTS_SOURCE,
    },
    {
      slug: 'extract_tool_facts',
      name: 'Extração esparsa de facts em ferramentas',
      event: 'tool_calling_after',
      description: 'Extrai descobertas técnicas relevantes de tool calls sem bloquear o turno principal.',
      enabled: true,
      source: EXTRACT_TOOL_FACTS_SOURCE,
    },
    {
      slug: 'update_work_history',
      name: 'Atualização de work/history.md',
      event: 'agent_message_after',
      description: 'Atualiza memory/work/history.md no escopo ativo e no usuário ao fim do turno respeitando o limite máximo de tamanho.',
      enabled: true,
      source: UPDATE_WORK_HISTORY_SOURCE,
    },
    {
      slug: 'consolidate_memory',
      name: 'Consolidação de memória no fim da sessão',
      event: 'session_end',
      description: 'Consolida facts/*.txt desde # consolidated-until, aplica updates cirúrgicos com Axiomas [AXI-XX] e regenera BRIEF.md.',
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
      description: 'Avalia (turno anterior, resposta anterior, reação atual) em contexto isolado e grava sinais append-only em .agents/evals/*.txt.',
      enabled: true,
      source: CAPTURE_EVAL_SIGNAL_SOURCE,
    },
    {
      slug: 'consolidate_evals',
      name: 'Consolidação de evals para improvements (fim de sessão)',
      event: 'session_end',
      description: 'Consolida sinais pendentes de evals/*.txt após checkpoint, deduplica contra memória/skills/proposals abertas e chama improvements.propose.',
      enabled: true,
      source: CONSOLIDATE_EVALS_SOURCE,
    },
  ],
};
