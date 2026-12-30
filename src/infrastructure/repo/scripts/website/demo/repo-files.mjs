/**
 * Source files for the demo repository shown in website screenshots.
 * Represents a realistic harness engineering repository (`harness-engineer`) with
 * explicit routing, tool ACL validation, TypeScript hook packs, memories, commands,
 * triggers, and unit tests. All content stays 100% in English for clean captures.
 */
export const demoRepoName = 'harness-engineer';

export const demoRepoFiles = {
  'package.json': `${JSON.stringify(
    {
      name: 'harness-engineer',
      version: '1.3.0',
      private: true,
      type: 'module',
      scripts: {
        test: 'vitest run',
        lint: 'biome check .',
        typecheck: 'tsc --noEmit',
      },
      dependencies: {
        zod: '^3.24.1',
      },
      devDependencies: {
        '@biomejs/biome': '^1.9.4',
        typescript: '^5.7.2',
        vitest: '^2.1.8',
      },
    },
    null,
    2,
  )}\n`,
  'README.md': `# harness-engineer

Explicit agent harness, tool ACL validator, and Line routing runtime.

## Structure

- \`src/routing/send-task.ts\` validates formal \`send_task\` station transitions and retry bounds.
- \`src/acl/check-permission.ts\` evaluates per-station tool, file, and MCP allowlists.
- \`src/hooks/evaluate-hooks.ts\` executes scoped hook packs with \`Subproject > Project > User\` precedence.
- \`.agents/\` holds versioned agents, Lines, hooks, commands, memories, and triggers in Git.
`,
  'docs/routing.md': `# Station routing rules

1. Every \`send_task\` payload must name an allowed next station from the Line graph.
2. Quality-gate stations route rejected diffs back to \`Plan\` up to \`maxRetries\` before halting.
3. Human-gate stations pause the Line durably while preserving the isolated Git worktree.
4. Terminal stations close the run; downstream stations cannot reopen a completed task.
`,
  'docs/acl-policy.md': `# Per-station ACL policy

- Explorer and Planner stations remain strictly read-only.
- Builder stations may write only inside approved repository paths.
- Reviewer stations inspect diffs, run checks, and return structured evidence without write access.
- Secrets live in local \`.agents/.env\` (mode 0600), mapped from non-secret refs in \`.agents/secrets.yaml\`.
`,
  'src/routing/send-task.ts': `export interface StationEdge {
  from: string;
  allowedTargets: string[];
  maxRetries?: number;
}

export interface SendTaskPayload {
  fromStation: string;
  toStation: string;
  attempt: number;
  summary: string;
}

export function validateTransition(edges: StationEdge[], payload: SendTaskPayload): { ok: boolean; reason?: string } {
  const edge = edges.find((entry) => entry.from === payload.fromStation);
  if (!edge) return { ok: false, reason: \`Unknown station: \${payload.fromStation}\` };
  if (!edge.allowedTargets.includes(payload.toStation)) {
    return { ok: false, reason: \`Transition \${payload.fromStation} -> \${payload.toStation} is not allowed\` };
  }
  const limit = edge.maxRetries ?? 3;
  if (payload.attempt > limit) {
    return { ok: false, reason: \`Retry budget exhausted (\${payload.attempt}/\${limit})\` };
  }
  return { ok: true };
}
`,
  'src/acl/check-permission.ts': `export interface StationPolicy {
  stationId: string;
  allowedTools: string[];
  requireApproval: string[];
}

export function evaluateToolAccess(policy: StationPolicy, toolName: string): 'allow' | 'ask' | 'deny' {
  if (policy.requireApproval.includes(toolName)) return 'ask';
  if (policy.allowedTools.includes(toolName)) return 'allow';
  return 'deny';
}
`,
  'src/hooks/evaluate-hooks.ts': `export type HookScope = 'subproject' | 'project' | 'user';

export interface HookEntry {
  name: string;
  scope: HookScope;
  event: string;
  enabled: boolean;
}

const SCOPE_ORDER: Record<HookScope, number> = {
  subproject: 3,
  project: 2,
  user: 1,
};

export function resolveEffectiveHooks(entries: HookEntry[], event: string): HookEntry[] {
  const byName = new Map<string, HookEntry>();
  for (const entry of entries) {
    if (entry.event !== event) continue;
    const current = byName.get(entry.name);
    if (!current || SCOPE_ORDER[entry.scope] > SCOPE_ORDER[current.scope]) {
      byName.set(entry.name, entry);
    }
  }
  return [...byName.values()].filter((entry) => entry.enabled);
}
`,
  'test/send-task.test.ts': `import { describe, expect, it } from 'vitest';
import { validateTransition } from '../src/routing/send-task';

describe('validateTransition', () => {
  const edges = [
    { from: 'plan', allowedTargets: ['execute'] },
    { from: 'execute', allowedTargets: ['review'] },
    { from: 'review', allowedTargets: ['plan', 'release-gate'], maxRetries: 2 },
  ];

  it('accepts an allowed handoff within retry budget', () => {
    expect(validateTransition(edges, { fromStation: 'review', toStation: 'plan', attempt: 1, summary: 'Fix edge case' })).toEqual({ ok: true });
  });

  it('rejects transitions missing from the Line graph', () => {
    expect(validateTransition(edges, { fromStation: 'plan', toStation: 'release-gate', attempt: 1, summary: 'Skip QA' }).ok).toBe(false);
  });
});
`,
  '.agents/hooks/tool_calling_before/guard_destructive_shell.ts': `import { defineHook } from '@dotagents/sdk';

const BLOCKED = [
  /\\brm\\s+-rf\\s+\\//i,
  /\\bgit\\s+push\\s+--force\\b/i,
];

export default defineHook({
  name: 'guard_destructive_shell',
  description: 'Blocks destructive shell calls.',
  event: 'tool_calling_before',
  tags: ['safety', 'acl'],
  match: {
    toolName: ['run_shell', 'bash'],
  },
  onFailure: 'continue',
  timeoutMs: 10_000,
  async run(event, ctx) {
    const raw = JSON.stringify(event.toolInput ?? {});
    if (BLOCKED.some((re) => re.test(raw))) {
      return {
        block: { reason: \`Blocked for \${ctx.actor.name}\` },
      };
    }
  },
});
`,
  '.agents/hooks/session_start/inject_repo_rules.ts': `import { defineHook } from '@dotagents/sdk';

export default defineHook({
  name: 'inject_repo_rules',
  description: 'Injects concise repository boundaries at session start.',
  event: 'session_start',
  tags: ['context', 'rules'],
  onFailure: 'continue',
  timeoutMs: 5_000,
  async run() {
    return {
      appendContext: 'Follow ACL boundaries and cite evidence paths.',
    };
  },
});
`,
  '.agents/hooks/session_end/audit_send_task.ts': `import { defineHook } from '@dotagents/sdk';

export default defineHook({
  name: 'audit_send_task',
  description: 'Records station handoff telemetry at session end.',
  event: 'session_end',
  tags: ['audit', 'lines'],
  onFailure: 'continue',
  timeoutMs: 10_000,
  async run(event, ctx) {
    return { note: \`Audit logged: \${ctx.actor.name} (\${event.event})\` };
  },
});
`,
  '.agents/memories/memory.md': `# Project Memory

## Core conventions
- Validate every \`send_task\` transition against \`allowedNextStepIds\`.
- Keep Explorer, Planner, and Reviewer stations read-only.
- Route rejected Review Gate outcomes back to \`Plan\` with exact file evidence.
`,
  '.agents/memories/architecture/routing.md': `# Routing invariants
- Retry budget defaults to 3 attempts on quality gates.
- Human gates preserve the isolated Git worktree until resolved via UI or CLI.
`,
  '.agents/commands/review-pr.md': `---
name: review-pr
description: Run an independent read-only PR review against repository contracts.
---

Inspect git diff, check ACL boundaries, run tests, and report verified findings by severity.
`,
  '.agents/triggers/nightly-harness-audit.md': `---
name: nightly-harness-audit
description: Audit hook precedence and station ACL drift nightly.
schedule: "0 3 * * *"
---

Run read-only checks on \`.agents/hooks/\` and \`.agents/lines/\`.
`,
  'tsconfig.json': `${JSON.stringify(
    {
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        strict: true,
        outDir: 'dist',
        skipLibCheck: true,
      },
      include: ['src', 'test'],
    },
    null,
    2,
  )}\n`,
  '.gitignore': 'node_modules/\ndist/\n.env\n',
};

/**
 * Unstaged changes written right after the initial demo commit so `Workspace > Git Diff`
 * always renders a realistic, crisp +/- diff inside `harness-engineer`.
 */
export const demoUnstagedFiles = {
  'src/routing/send-task.ts': `export interface StationEdge {
  from: string;
  allowedTargets: string[];
  maxRetries?: number;
  requireEvidence?: boolean;
}

export interface SendTaskPayload {
  fromStation: string;
  toStation: string;
  attempt: number;
  summary: string;
  evidencePaths?: string[];
}

export function validateTransition(edges: StationEdge[], payload: SendTaskPayload): { ok: boolean; reason?: string } {
  const edge = edges.find((entry) => entry.from === payload.fromStation);
  if (!edge) return { ok: false, reason: \`Unknown station: \${payload.fromStation}\` };
  if (!edge.allowedTargets.includes(payload.toStation)) {
    return { ok: false, reason: \`Transition \${payload.fromStation} -> \${payload.toStation} is not allowed\` };
  }
  if (edge.requireEvidence && (!payload.evidencePaths || payload.evidencePaths.length === 0)) {
    return { ok: false, reason: \`Evidence paths required for \${payload.fromStation} -> \${payload.toStation}\` };
  }
  const limit = edge.maxRetries ?? 3;
  if (payload.attempt > limit) {
    return { ok: false, reason: \`Retry budget exhausted (\${payload.attempt}/\${limit})\` };
  }
  return { ok: true };
}
`,
  'test/send-task.test.ts': `import { describe, expect, it } from 'vitest';
import { validateTransition } from '../src/routing/send-task';

describe('validateTransition', () => {
  const edges = [
    { from: 'plan', allowedTargets: ['execute'] },
    { from: 'execute', allowedTargets: ['review'], requireEvidence: true },
    { from: 'review', allowedTargets: ['plan', 'release-gate'], maxRetries: 2 },
  ];

  it('accepts an allowed handoff within retry budget', () => {
    expect(validateTransition(edges, { fromStation: 'review', toStation: 'plan', attempt: 1, summary: 'Fix edge case' })).toEqual({ ok: true });
  });

  it('rejects execute -> review when evidence paths are omitted', () => {
    const result = validateTransition(edges, { fromStation: 'execute', toStation: 'review', attempt: 1, summary: 'Ready' });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('Evidence paths required');
  });

  it('rejects transitions missing from the Line graph', () => {
    expect(validateTransition(edges, { fromStation: 'plan', toStation: 'release-gate', attempt: 1, summary: 'Skip QA' }).ok).toBe(false);
  });
});
`,
};
