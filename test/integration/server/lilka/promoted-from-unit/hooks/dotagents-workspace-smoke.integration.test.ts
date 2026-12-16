import { afterEach, describe, expect, it } from 'bun:test';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { cloneGlobalHooksDirectory, DotAgentsHookLoaderService } from '@/server/lilka/hooks/application/services/dotagents-hook-loader.service';
import { DotAgentsTsHookExecutorService } from '@/server/lilka/hooks/application/services/dotagents-ts-hook-executor.service';
import { ProjectConfigFileService } from '@/server/lilka/projects/domain/services/project-config-file.service';
import { DotAgentsScriptRunnerService } from '@/server/lilka/tools/application/services/dotagents-script-runner.service';
import { cloneGlobalToolsDirectory, DotAgentsToolFilesService } from '@/server/lilka/tools/application/services/dotagents-tool-files.service';
import { DotAgentsToolLoaderService } from '@/server/lilka/tools/application/services/dotagents-tool-loader.service';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { DotAgentsSdkSyncService } from '@/server/shared/dotagents';
import { hasDotAgentsProjectRoot } from '@/server/shared/dotagents/dotagents-project-config.schema';
import type { DotAgentsContext } from '@/shared/dotagents-sdk';

const execFileAsync = promisify(execFile);
const originalHome = process.env.LILKA_AGENTS_HOME;
const tempDirs: string[] = [];

async function createTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  if (originalHome === undefined) delete process.env.LILKA_AGENTS_HOME;
  else process.env.LILKA_AGENTS_HOME = originalHome;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

async function seedIsolatedHarnessWorkspace() {
  const sandbox = await createTempDir('dotagents-smoke-');
  const userAgents = join(sandbox, 'user-agents');
  const projectRoot = join(sandbox, 'project');
  const projectAgents = join(projectRoot, '.agents');

  await mkdir(userAgents, { recursive: true });
  await mkdir(projectRoot, { recursive: true });
  await writeFile(join(projectRoot, 'package.json'), JSON.stringify({ name: 'fixture-app', version: '1.0.0' }, null, 2), 'utf8');
  await execFileAsync('git', ['init'], { cwd: projectRoot });

  process.env.LILKA_AGENTS_HOME = userAgents;
  const sdkSync = new DotAgentsSdkSyncService();
  await sdkSync.syncUserSdk(userAgents);
  await mkdir(projectAgents, { recursive: true });
  await sdkSync.cleanupLegacyAgentsSdkArtifacts(projectAgents);

  // Seed isolated global catalog tools (~/.agents/tools/)
  await mkdir(join(userAgents, 'tools', 'git'), { recursive: true });
  await mkdir(join(userAgents, 'tools', 'workspace'), { recursive: true });

  await writeFile(
    join(userAgents, 'tools', 'git', 'index.ts'),
    `import { defineToolPack } from '@dotagents/sdk';\nimport gitQuickStatus from './git_quick_status';\nexport default defineToolPack({ name: 'git', description: 'Git tools', tools: [gitQuickStatus] });\n`,
    'utf8',
  );
  await writeFile(
    join(userAgents, 'tools', 'git', 'git_quick_status.ts'),
    `import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { defineTool, z } from '@dotagents/sdk';

const execFileAsync = promisify(execFile);

export default defineTool({
  name: 'git_quick_status',
  description: 'Returns branch and short working tree status.',
  pack: 'git',
  readOnly: true,
  runtime: 'sandbox',
  timeoutMs: 15_000,
  input: z.object({ includeBranch: z.boolean().default(true) }),
  async execute(input, ctx) {
    const cwd = ctx.workspace.projectRoot ?? ctx.workspace.cwd;
    if (!cwd) throw new Error('No cwd');
    const args = input.includeBranch ? ['status', '--short', '--branch'] : ['status', '--short'];
    const { stdout } = await execFileAsync('git', args, { cwd });
    const lines = stdout.trim().split(/\\r?\\n/).filter(Boolean);
    return { cwd, actor: ctx.actor.kind, entries: lines };
  },
});
`,
    'utf8',
  );

  await writeFile(
    join(userAgents, 'tools', 'workspace', 'index.ts'),
    `import { defineToolPack } from '@dotagents/sdk';
import classifyRisk from './classify_risk';
import readProjectFile from './read_project_file';
import summarizeText from './summarize_text';
export default defineToolPack({ name: 'workspace', description: 'Workspace tools', tools: [classifyRisk, readProjectFile, summarizeText] });
`,
    'utf8',
  );
  await writeFile(
    join(userAgents, 'tools', 'workspace', 'classify_risk.ts'),
    `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'classify_risk',
  description: 'Classifies risky actions.',
  pack: 'workspace',
  readOnly: true,
  runtime: 'in-process',
  input: z.object({ action: z.string().min(1) }),
  async execute(input, ctx) {
    if (ctx.decisions) {
      const verdict = await ctx.decisions.predicate({ prompt: 'Risky?', state: input.action });
      return { source: 'decisions-api', risky: verdict.value };
    }
    return { source: 'fallback', risky: false };
  },
});
`,
    'utf8',
  );
  await writeFile(
    join(userAgents, 'tools', 'workspace', 'read_project_file.ts'),
    `import { readFile } from 'node:fs/promises';
import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'read_project_file',
  description: 'Reads file content.',
  pack: 'workspace',
  readOnly: true,
  runtime: 'in-process',
  input: z.object({ path: z.string().min(1) }),
  async execute(input, ctx) {
    const content = await readFile(input.path, 'utf8');
    return { content, actor: ctx.actor.kind };
  },
});
`,
    'utf8',
  );
  await writeFile(
    join(userAgents, 'tools', 'workspace', 'summarize_text.ts'),
    `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'summarize_text',
  description: 'Summarizes text.',
  pack: 'workspace',
  readOnly: true,
  runtime: 'in-process',
  input: z.object({ text: z.string().min(1) }),
  async execute(input, ctx) {
    const llm = ctx.supportModel ?? ctx.model;
    const response = await llm.generateText({ prompt: input.text });
    return { summary: response.text };
  },
});
`,
    'utf8',
  );

  // Seed isolated global hooks (~/.agents/hooks/)
  await mkdir(join(userAgents, 'hooks', 'user_message_before'), { recursive: true });
  await mkdir(join(userAgents, 'hooks', 'session_end'), { recursive: true });
  await writeFile(
    join(userAgents, 'hooks', 'user_message_before', 'inject_project_brief.ts'),
    `import { defineHook } from '@dotagents/sdk';
export default defineHook({
  name: 'inject_project_brief',
  event: 'user_message_before',
  async run(_event, ctx) {
    return { appendContext: [{ section: 'instructions', content: \`Actor: \${ctx.actor.name}\` }] };
  },
});
`,
    'utf8',
  );
  await writeFile(
    join(userAgents, 'hooks', 'session_end', 'session_audit.ts'),
    `import { defineHook } from '@dotagents/sdk';
export default defineHook({
  name: 'session_audit',
  event: 'session_end',
  async run(_event, ctx) {
    return { patchMetadata: { lastAuditActor: \`\${ctx.actor.kind}:\${ctx.actor.name}\` } };
  },
});
`,
    'utf8',
  );

  // Literally clone global tools & hooks into the isolated project ./.agents/
  await cloneGlobalToolsDirectory(userAgents, projectAgents, { overwriteExisting: true });
  await cloneGlobalHooksDirectory(userAgents, projectAgents, { overwriteExisting: true });

  // Add project-specific local tool + project-specific blocking hook
  await writeFile(
    join(projectAgents, 'tools', 'workspace', 'project_info.ts'),
    `import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'project_info',
  description: 'Reads project package.json.',
  pack: 'workspace',
  readOnly: true,
  runtime: 'in-process',
  input: z.object({ includeScripts: z.boolean().default(false) }),
  async execute(_input, ctx) {
    const pkg = JSON.parse(await readFile(join(ctx.workspace.projectRoot ?? '', 'package.json'), 'utf8'));
    return { name: pkg.name, actor: ctx.actor };
  },
});
`,
    'utf8',
  );
  await mkdir(join(projectAgents, 'hooks', 'tool_calling_before'), { recursive: true });
  await writeFile(
    join(projectAgents, 'hooks', 'tool_calling_before', 'strict_dev_guard.ts'),
    `import { defineHook } from '@dotagents/sdk';
export default defineHook({
  name: 'strict_dev_guard',
  event: 'tool_calling_before',
  match: { toolName: ['git_reset_hard'] },
  async run(event) {
    return { block: { reason: \`Blocked \${event.toolName}\` } };
  },
});
`,
    'utf8',
  );

  // Seed 6 isolated agents inside project/.agents/agents/*/AGENT.md
  const agents = [
    { slug: 'lilkagent', name: 'lilkagent' },
    { slug: 'architect', name: 'Architect' },
    { slug: 'backend-engineer', name: 'Backend Engineer', extraHook: '  tool_calling_before: tool_calling_before/strict_dev_guard\n' },
    { slug: 'frontend-engineer', name: 'Frontend Engineer' },
    { slug: 'qa-reviewer', name: 'QA Reviewer' },
    { slug: 'security-auditor', name: 'Security Auditor' },
  ];
  for (const agent of agents) {
    const dir = join(projectAgents, 'agents', agent.slug);
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, 'AGENT.md'),
      `---
schema: 1
name: ${agent.name}
hooks:
  user_message_before: user_message_before/inject_project_brief
  session_end: session_end/session_audit
${agent.extraHook ?? ''}---
System prompt for ${agent.name}.
`,
      'utf8',
    );
  }

  return { userAgents, projectRoot, projectAgents };
}

function makeContext(
  workspace: { projectRoot: string; agentsRoot: string; globalAgentsRoot: string },
  overrides?: Partial<DotAgentsContext<Record<string, unknown>>>,
): DotAgentsContext<Record<string, unknown>> {
  return {
    model: {
      id: 'anthropic/claude-sonnet-4-5',
      provider: 'anthropic',
      generateText: async ({ prompt }) => ({ text: `model-summary:${(prompt ?? '').slice(0, 32)}` }),
      generateObject: async ({ schema }) => ({ object: schema.parse({ risky: false, reason: 'ok' }) }),
    },
    supportModel: {
      id: 'anthropic/claude-haiku-4-5',
      provider: 'anthropic',
      generateText: async ({ prompt }) => ({ text: `fast-summary:${(prompt ?? '').slice(0, 32)}` }),
      generateObject: async ({ schema }) => ({ object: schema.parse({ risky: false, reason: 'ok' }) }),
    },
    decisions: {
      predicate: async ({ state }) => ({ value: state.includes('DROP TABLE'), probability: 0.94, confidence: 0.91 }),
      choice: async ({ options }) => ({ selectedId: options[0]?.id ?? null, abstained: false }),
      score: async () => ({ expected: 1, probabilities: { '1': 1 } }),
    },
    actor: { kind: 'agent', id: 'lilkagent', name: 'lilkagent', depth: 0 },
    workspace: {
      projectId: 'fixture-project',
      projectRoot: workspace.projectRoot,
      agentsRoot: workspace.agentsRoot,
      globalAgentsRoot: workspace.globalAgentsRoot,
      cwd: workspace.projectRoot,
    },
    session: { runId: 'run-smoke', conversationId: 'conv-smoke', taskId: null, principal: 'tester' },
    log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
    host: {},
    ...overrides,
  };
}

describe('DotAgents isolated workspace smoke harness (self-contained temp fixtures)', () => {
  it('stores project subprojects exclusively in SQLite and never writes .sdk/, node_modules/, or tsconfig.json into .agents/', async () => {
    const { userAgents, projectAgents } = await seedIsolatedHarnessWorkspace();

    expect(existsSync(join(projectAgents, 'config.yaml'))).toBe(false);
    expect(existsSync(join(projectAgents, '.dotagents.tsconfig.json'))).toBe(false);
    expect(existsSync(join(projectAgents, '.sdk'))).toBe(false);
    expect(existsSync(join(projectAgents, 'node_modules'))).toBe(false);
    expect(existsSync(join(projectAgents, 'tsconfig.json'))).toBe(false);
    expect(existsSync(join(userAgents, '.sdk'))).toBe(false);
    expect(existsSync(join(userAgents, 'node_modules'))).toBe(false);
    expect(existsSync(join(userAgents, 'tsconfig.json'))).toBe(false);
    expect(await hasDotAgentsProjectRoot(projectAgents)).toBe(true);

    // Zero loose .ts files in .agents/tools/ or .agents/hooks/
    const rootTools = (await readdir(join(projectAgents, 'tools'), { withFileTypes: true })).filter((e) => e.isFile() && e.name.endsWith('.ts'));
    const rootHooks = (await readdir(join(projectAgents, 'hooks'), { withFileTypes: true })).filter((e) => e.isFile() && e.name.endsWith('.ts'));
    expect(rootTools).toEqual([]);
    expect(rootHooks).toEqual([]);

    let storedSubprojects: Array<{ path: string; name?: string }> = [];
    const repo = {
      findById: async () => ({ id: 'proj-1', subprojects: storedSubprojects }),
      update: async (_id: string, patch: { subprojects?: Array<{ path: string; name?: string }> }) => {
        storedSubprojects = patch.subprojects ?? [];
      },
    };
    const service = new ProjectConfigFileService(repo as never);
    const saved = await service.writeSubprojects({ id: 'proj-1' }, [{ path: 'packages/api', name: 'API' }]);
    expect(saved).toEqual([{ path: 'packages/api', name: 'API' }]);
    expect(await service.readSubprojects({ id: 'proj-1', subprojects: undefined })).toEqual([{ path: 'packages/api', name: 'API' }]);
    expect(existsSync(join(projectAgents, 'config.yaml'))).toBe(false);
  });

  it('clones and executes grouped TS tools, event-folder hooks, and 6 agent bindings in complete isolation', async () => {
    const { userAgents, projectRoot, projectAgents } = await seedIsolatedHarnessWorkspace();

    const fakeDataSource = {
      getRepository: () => ({
        findOneBy: async ({ id }: { id: string }) => (id === 'fixture-project' ? { id: 'fixture-project', localFolderPath: projectRoot } : null),
      }),
    };
    const fakeRegistry = { values: () => [] as ToolDefinition[] };
    const filesService = new DotAgentsToolFilesService(fakeDataSource as never, fakeRegistry as never);

    const globalCatalog = await filesService.listGlobalCatalog();
    expect(globalCatalog.tools.map((t) => t.slug)).toEqual(
      expect.arrayContaining(['classify_risk', 'git_quick_status', 'read_project_file', 'summarize_text']),
    );
    expect(globalCatalog.packs.map((p) => p.slug)).toEqual(expect.arrayContaining(['git', 'workspace']));

    const projectTools = await filesService.listProjectTools('fixture-project');
    expect(projectTools.tools.map((t) => `${t.packSlug}/${t.slug}`).sort()).toEqual([
      'git/git_quick_status',
      'workspace/classify_risk',
      'workspace/project_info',
      'workspace/read_project_file',
      'workspace/summarize_text',
    ]);
    for (const tool of projectTools.tools) {
      expect(tool.linkKind).toBe('local');
      expect(tool.source).not.toContain('@agents/');
      expect(tool.source).not.toContain('.extend(');
    }

    const registered = new Map<string, ToolDefinition>();
    const registryContract = {
      get: (name: string) => registered.get(name),
      register: (name: string, def: ToolDefinition) => registered.set(name, def),
    };
    const logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };
    const runner = new DotAgentsScriptRunnerService();
    const capabilities = { build: () => ({ workspace: { validateRead: async (p: string) => join(projectRoot, p) } }) };
    const contextFactory = {
      build: async (input: { actor?: Partial<DotAgentsContext['actor']> }) =>
        makeContext(
          { projectRoot, agentsRoot: projectAgents, globalAgentsRoot: userAgents },
          {
            actor: {
              kind: input.actor?.kind ?? 'agent',
              id: input.actor?.id ?? 'lilkagent',
              name: input.actor?.name ?? 'lilkagent',
              depth: input.actor?.depth ?? 0,
            },
          },
        ),
    };

    const toolLoader = new DotAgentsToolLoaderService(
      logger as never,
      filesService,
      runner,
      registryContract as never,
      capabilities as never,
      contextFactory as never,
    );

    const projectDefs = await toolLoader.loadProjectToolDefinitions('fixture-project');
    expect(projectDefs.size).toBe(5);

    // 1) Local in-process tool executed by subagent
    const pkgInfo = (await projectDefs.get('project_info')!.execute!({ includeScripts: false }, undefined, {
      projectId: 'fixture-project',
      agentId: 'qa-reviewer',
      agentName: 'QA Reviewer',
      subagent: { currentDepth: 1, role: 'worker' },
    })) as { name: string; actor: { kind: string; name: string } };
    expect(pkgInfo.name).toBe('fixture-app');
    expect(pkgInfo.actor.kind).toBe('subagent');

    // 2) Literally cloned tool using optional Decisions API
    const risk = (await projectDefs.get('classify_risk')!.execute!({ action: 'DROP TABLE users;' }, undefined, {
      projectId: 'fixture-project',
      agentId: 'security-auditor',
      agentName: 'Security Auditor',
    })) as { source: string; risky: boolean };
    expect(risk.source).toBe('decisions-api');
    expect(risk.risky).toBe(true);

    // 3) Literally cloned sandbox tool running in ephemeral Bun subprocess
    const gitStatus = (await projectDefs.get('git_quick_status')!.execute!({ includeBranch: true }, undefined, {
      projectId: 'fixture-project',
      agentId: 'backend-engineer',
      agentName: 'Backend Engineer',
    })) as { actor: string; entries: string[]; cwd: string };
    expect(gitStatus.actor).toBe('agent');
    expect(gitStatus.cwd).toBe(projectRoot);
    expect(Array.isArray(gitStatus.entries)).toBe(true);

    // 4) Validate all 6 isolated fixture agents resolve 1 hook per event cleanly
    const hookLoader = new DotAgentsHookLoaderService(fakeDataSource as never);
    const agentNames = ['lilkagent', 'Architect', 'Backend Engineer', 'Frontend Engineer', 'QA Reviewer', 'Security Auditor'];
    for (const agentName of agentNames) {
      const bindings = await hookLoader.readAgentBindings({ projectId: 'fixture-project', agentName });
      expect(bindings).not.toBeNull();
      const beforeMsg = await hookLoader.resolveHooksForAgentEvent({ projectId: 'fixture-project', agentName, event: 'user_message_before' });
      expect(beforeMsg.diagnostics).toEqual([]);
      expect(beforeMsg.hooks).toHaveLength(1);
    }

    // 5) Execute project tool_calling_before hook (`strict_dev_guard`) and session_end audit hook
    const hookExecutor = new DotAgentsTsHookExecutorService(logger as never, hookLoader, contextFactory as never, fakeDataSource as never);
    const blocked = await hookExecutor.executeForEvent({
      eventName: 'tool_calling_before',
      event: {
        boundary: 'tool',
        phase: 'before',
        operationId: 'op-smoke-1',
        planRevision: 1,
        projectId: 'fixture-project',
        agentName: 'Backend Engineer',
        toolName: 'git_reset_hard',
      },
      state: { toolInput: { ref: 'HEAD~1' } },
    });
    expect(blocked.blocked?.hookRef).toBe('tool_calling_before/strict_dev_guard');

    const audited = await hookExecutor.executeForEvent({
      eventName: 'session_end',
      event: {
        boundary: 'run',
        phase: 'after',
        operationId: 'op-smoke-2',
        planRevision: 1,
        projectId: 'fixture-project',
        agentName: 'lilkagent',
        parentRunId: 'parent-1',
      },
      state: {},
    });
    expect((audited.state.metadata as Record<string, unknown>)?.lastAuditActor).toBe('subagent:lilkagent');
  });
});
