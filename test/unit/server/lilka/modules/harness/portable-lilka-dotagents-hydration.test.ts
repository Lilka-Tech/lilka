import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectHarnessService } from '@/server/lilka/harness/application/services/project-harness.service';
import { PortableHistoryBundleService } from '@/server/lilka/harness/history/portable-history-bundle.service';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableConfigurationImportService } from '@/server/lilka/harness/portable-resources/portable-configuration-import.service';
import { DOTAGENTS_SCRIPT_TOOLS } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';
import { hasDotAgentsProjectRoot } from '@/server/shared/dotagents/dotagents-project-config.schema';
import { ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

const SYSTEM_CODE_TOOLS = new Set(['project_structure', 'grep_search', 'ast_edit', 'file_edit_range', 'class_diagram', 'ast_grep', 'extract_symbols']);
const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

async function createFixtureDotAgentsProject() {
  const projectRoot = await mkdtemp(join(tmpdir(), 'lilka-portable-hydration-'));
  tempDirs.push(projectRoot);
  const dotAgentsRoot = join(projectRoot, '.agents');

  const agents = [
    { slug: 'lilkagent', id: '22222222-2222-4222-8222-222222222200', name: 'lilkagent', tools: ['tool:builtin/list_lines', 'tool:builtin/file_read'] },
    { slug: 'architect', id: '22222222-2222-4222-8222-222222222201', name: 'Architect', tools: ['tool:builtin/project_structure'] },
    { slug: 'frontend-engineer', id: '22222222-2222-4222-8222-222222222202', name: 'Frontend Engineer', tools: ['tool:builtin/file_read'] },
    { slug: 'backend-engineer', id: '22222222-2222-4222-8222-222222222203', name: 'Backend Engineer', tools: ['tool:builtin/file_read'] },
    { slug: 'qa-reviewer', id: '22222222-2222-4222-8222-222222222204', name: 'QA Reviewer', tools: ['tool:builtin/grep_search'] },
    { slug: 'security-auditor', id: '22222222-2222-4222-8222-222222222205', name: 'Security Auditor', tools: ['tool:builtin/grep_search'] },
  ];

  for (const agent of agents) {
    const dir = join(dotAgentsRoot, 'agents', agent.slug);
    await mkdir(join(dir, 'conversations'), { recursive: true });
    await writeFile(
      join(dir, 'agent.md'),
      `---
id: ${agent.id}
name: ${agent.name}
description: Fixture agent ${agent.name}
tools:
  allow:
${agent.tools.map((tool) => `    - ${tool}`).join('\n')}
---
You are ${agent.name}.
`,
      'utf8',
    );
  }

  await writeFile(
    join(dotAgentsRoot, 'agents', 'lilkagent', 'conversations', 'demo-chat.md'),
    `# Demo Conversation

## User
Check repository status.

## Assistant
All checks green.
`,
    'utf8',
  );

  // Sub-line
  const subLineDir = join(dotAgentsRoot, 'lines', 'security-qa-sub-line');
  await mkdir(subLineDir, { recursive: true });
  await writeFile(
    join(subLineDir, 'line.md'),
    `---
id: 33333333-3333-4333-8333-333333333301
name: Security & QA Sub-Line
entry: step:44444444-4444-4444-8444-444444444401
stations:
  - id: step:44444444-4444-4444-8444-444444444401
    name: QA Review
    agent: agent:22222222-2222-4222-8222-222222222204
    next:
      - step:44444444-4444-4444-8444-444444444402
  - id: step:44444444-4444-4444-8444-444444444402
    name: Completed
    kind: final
  - id: step:44444444-4444-4444-8444-444444444403
    name: Failed
    kind: fail
---
Sub-line for security and QA review.
`,
    'utf8',
  );

  // Main line with parallel aggregator + sub-line aggregator + conversation + task
  const mainLineDir = join(dotAgentsRoot, 'lines', 'feature-delivery-line');
  await mkdir(join(mainLineDir, 'conversations'), { recursive: true });
  await mkdir(join(mainLineDir, 'tasks'), { recursive: true });
  await writeFile(
    join(mainLineDir, 'line.md'),
    `---
id: 33333333-3333-4333-8333-333333333302
name: Feature Delivery Line
entry: step:44444444-4444-4444-8444-444444444411
stations:
  - id: step:44444444-4444-4444-8444-444444444411
    name: Architecture Plan
    agent: agent:22222222-2222-4222-8222-222222222201
    next:
      - step:44444444-4444-4444-8444-444444444412
      - step:44444444-4444-4444-8444-444444444418
  - id: step:44444444-4444-4444-8444-444444444412
    name: Parallel Implementation
    next:
      - step:44444444-4444-4444-8444-444444444415
  - id: step:44444444-4444-4444-8444-444444444413
    name: Frontend Track
    agent: agent:22222222-2222-4222-8222-222222222202
    parent: step:44444444-4444-4444-8444-444444444412
  - id: step:44444444-4444-4444-8444-444444444414
    name: Backend Track
    agent: agent:22222222-2222-4222-8222-222222222203
    parent: step:44444444-4444-4444-8444-444444444412
  - id: step:44444444-4444-4444-8444-444444444415
    name: Security & QA Sub-Line Gate
    kind: quality_gate
    sub_line: agency:33333333-3333-4333-8333-333333333301
    next:
      - step:44444444-4444-4444-8444-444444444416
  - id: step:44444444-4444-4444-8444-444444444416
    name: Release Summary
    agent: agent:22222222-2222-4222-8222-222222222201
    next:
      - step:44444444-4444-4444-8444-444444444417
      - step:44444444-4444-4444-8444-444444444418
  - id: step:44444444-4444-4444-8444-444444444417
    name: Completed
    kind: final
  - id: step:44444444-4444-4444-8444-444444444418
    name: Failed
    kind: fail
---
End-to-end delivery line fixture.
`,
    'utf8',
  );
  await writeFile(join(mainLineDir, 'conversations', 'line-run.md'), '# Line Run\n\n## User\nRun line.\n\n## Assistant\nDone.\n', 'utf8');
  await writeFile(join(mainLineDir, 'tasks', 'task-1.md'), '---\nid: 55555555-5555-4555-8555-555555555501\nstatus: completed\n---\nTask body.\n', 'utf8');

  return { projectRoot, dotAgentsRoot };
}

describe('Lilka .agents portable hydration & recovery (isolated temp fixtures)', () => {
  it('validates a portable .agents fixture with zero aggregator topology errors and discovers line conversations & tasks', async () => {
    const { dotAgentsRoot } = await createFixtureDotAgentsProject();
    expect(await hasDotAgentsProjectRoot(dotAgentsRoot)).toBe(true);

    const filesystem = new PortableFilesystem();
    const importer = new PortableConfigurationImportService(filesystem);
    const baseSnapshot = ProjectSnapshotSchema.parse({
      schemaVersion: 13,
      meta: { name: 'fixture-project', emoji: null, description: null, visibility: 'private', linkedAgentRefs: [], linkedAgencyRefs: [] },
      harness: { providers: [], models: [], mcps: [], agents: [], agencies: [], commands: [], skills: [] },
      memories: { profile: null, entries: [] },
      conversations: { items: [] },
      tasks: { items: [], comments: [], traces: [] },
      recordings: [],
      triggers: [],
      evalProposals: [],
    });

    const { snapshot } = await importer.buildSnapshotFromDisk(dotAgentsRoot, baseSnapshot);
    expect(snapshot.harness.agents.length).toBeGreaterThanOrEqual(6);
    expect(snapshot.harness.agencies.length).toBeGreaterThanOrEqual(2);

    const availableBuiltins = new Set([...DOTAGENTS_SCRIPT_TOOLS.map((tool) => tool.slug), ...SYSTEM_CODE_TOOLS]);
    const missingBuiltins = (snapshot.harness.builtinToolRequirements ?? []).map((req) => req.name).filter((name) => !availableBuiltins.has(name));
    expect(missingBuiltins).toEqual([]);

    for (const agency of snapshot.harness.agencies) {
      const parallelParents = new Set(agency.steps.flatMap((step) => (step.parentRef ? [step.parentRef] : [])));
      for (const step of agency.steps) {
        const isAggregator = !step.parentRef && (Boolean(step.subAgencyRef) || parallelParents.has(step.ref));
        if (isAggregator) {
          expect(step.allowedNextStepRefs.length).toBeLessThanOrEqual(1);
        }
      }
    }

    const bundle = new PortableHistoryBundleService();
    const inventory = await bundle.inventory(dotAgentsRoot);
    expect(inventory.some((entry) => entry.path.startsWith('agents/') && entry.path.includes('/conversations/'))).toBe(true);
    expect(inventory.some((entry) => entry.path.startsWith('lines/') && entry.path.includes('/conversations/'))).toBe(true);
    expect(inventory.some((entry) => entry.path.startsWith('lines/') && entry.path.includes('/tasks/'))).toBe(true);
  });

  it('recovers a project stuck in harnessSharingEnabled=true + pending_review and rolls back on reconcile error', async () => {
    const { projectRoot, dotAgentsRoot } = await createFixtureDotAgentsProject();
    const projectState = {
      id: 'proj-fixture',
      localFolderPath: projectRoot,
      harnessRepositoryPath: null as string | null,
      harnessSharingEnabled: true,
      harnessAdoptionStatus: 'pending_review' as 'pending_review' | 'adopted' | 'declined',
    };

    let reconcileCalls = 0;
    let shouldFailReconcile = true;

    const service = new ProjectHarnessService(
      {} as never,
      {} as never,
      {
        resolvePortable: async () => ({
          mode: 'workspace',
          root: dotAgentsRoot,
          projectRoot,
          repositoryRoot: projectRoot,
          ownershipBoundary: dotAgentsRoot,
          formatVersion: 1,
          migrationState: 'migrated',
          project: { ...projectState },
        }),
      } as never,
      { inspect: async () => ({ state: 'clean', repositoryMode: 'project', repositoryPath: projectRoot, changedPaths: [], error: null }) } as never,
      {
        findById: async () => ({ ...projectState }),
        update: async (_id: string, patch: Partial<typeof projectState>) => {
          Object.assign(projectState, patch);
          return { ...projectState };
        },
      } as never,
    );

    (service as unknown as { reconcile: () => Promise<unknown> }).reconcile = async () => {
      reconcileCalls += 1;
      if (shouldFailReconcile) throw new Error('Simulated reconcile failure');
      return { created: [], updated: [], archived: [], conflicts: [], pendingReview: [], rejected: [] };
    };

    await expect(service.ensureSharingFromDisk('proj-fixture')).rejects.toThrow('Simulated reconcile failure');
    expect(reconcileCalls).toBe(1);
    expect(projectState.harnessSharingEnabled).toBe(false);
    expect(projectState.harnessAdoptionStatus).toBe('pending_review');

    projectState.harnessSharingEnabled = true;
    projectState.harnessAdoptionStatus = 'pending_review';
    shouldFailReconcile = false;

    const recovered = await service.ensureSharingFromDisk('proj-fixture');
    expect(recovered.adopted).toBe(true);
    expect(reconcileCalls).toBe(2);
    expect(projectState.harnessSharingEnabled).toBe(true);
    expect(projectState.harnessAdoptionStatus).toBe('adopted');
  });
});
