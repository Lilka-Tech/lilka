import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableConfigurationImportService } from '@/server/lilka/harness/portable-resources/portable-configuration-import.service';
import { PortableConfigurationProjectionService } from '@/server/lilka/harness/portable-resources/portable-configuration-projection.service';
import { PortableConfigurationStore } from '@/server/lilka/harness/portable-resources/portable-configuration-store.service';
import { EMPTY_PROJECT_SNAPSHOT, type ProjectSnapshot, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

const tempRoots: string[] = [];

afterEach(async () => {
  for (const dir of tempRoots.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

function createBaseSnapshot(): ProjectSnapshot {
  return ProjectSnapshotSchema.parse({
    ...EMPTY_PROJECT_SNAPSHOT,
    meta: {
      ...EMPTY_PROJECT_SNAPSHOT.meta,
      name: 'Isolated Lilka Fixture',
      linkedAgentRefs: ['agent:22222222-2222-4222-8222-222222222203'],
      linkedAgencyRefs: ['agency:33333333-3333-4333-8333-333333333302'],
    },
    harness: {
      ...EMPTY_PROJECT_SNAPSHOT.harness,
      agents: [
        {
          ref: 'agent:22222222-2222-4222-8222-222222222203',
          name: 'Backend Engineer',
          description: 'Backend specialist',
          type: 'internal',
          systemPrompt: 'Enforce Clean Architecture.',
          toolUseMode: 'progressive',
          skillUseMode: 'progressive',
          mcpUseMode: 'progressive',
          toolExecutionMode: 'sync',
          modelRef: null,
          executionSequence: [],
          toolPermissionRefs: [],
          mcpRefs: [],
          skillRefs: [],
        },
      ],
      agencies: [
        {
          ref: 'agency:33333333-3333-4333-8333-333333333302',
          name: 'Feature Delivery Line',
          description: 'End-to-end delivery line',
          outputFormat: 'md',
          entryStepRef: null,
          steps: [],
        },
      ],
      commands: [
        {
          ref: 'command:71111111-1111-4111-8111-111111111101',
          name: 'review-pr',
          description: 'Review active diff',
          inputTemplate: 'Inspect git diff for DI & i18n issues.',
        },
      ],
    },
    triggers: [
      {
        ref: 'trigger:81111111-1111-4111-8111-111111111102',
        type: 'file-watch',
        name: 'Watch i18n catalogs',
        agencyRef: 'agency:33333333-3333-4333-8333-333333333302',
        isActive: true,
        folderPath: 'src/client/lilka/i18n',
        watchForAdditions: true,
        watchForModifications: true,
        filePattern: '*.ts',
        resumePrompt: 'Validate en/pt/es parity.',
      },
    ],
    evalProposals: [
      {
        ref: 'eval-proposal:a1111111-1111-4111-8111-111111111101',
        targetType: 'agent_prompt',
        targetRef: 'agent:22222222-2222-4222-8222-222222222203',
        title: 'Enforce Biome config guardrail',
        rationale: 'Prevent useImportType from stripping NestJS DI metadata.',
        proposedChange: { path: '.agents/agents/backend-engineer/agent.md', systemPromptDelta: 'Always pass --config-path.' },
        validationPlan: 'Run nestjs-di-imports.test.ts.',
        riskAssessment: 'Low risk.',
        status: 'pending',
        createdAt: '2026-12-16T00:00:00.000Z',
        updatedAt: '2026-12-16T00:00:00.000Z',
      },
    ],
  });
}

describe('Portable commands, triggers, and improvements (.agents/) round-trip (isolated)', () => {
  it('projects to .agents/commands, .agents/triggers, and .agents/improvements, hydrates back cleanly, and detects deletions', async () => {
    const portableRoot = await mkdtemp(join(tmpdir(), 'lilka-portable-extras-'));
    tempRoots.push(portableRoot);

    const filesystem = new PortableFilesystem();
    const store = new PortableConfigurationStore(filesystem);
    const importer = new PortableConfigurationImportService(filesystem);
    const projection = new PortableConfigurationProjectionService(store, filesystem, importer);

    const snapshot = createBaseSnapshot();
    await projection.project(portableRoot, snapshot, { pruneMissing: true });
    expect(await readdir(join(portableRoot, 'commands'))).toEqual(['review-pr.md']);
    expect(await readdir(join(portableRoot, 'triggers'))).toEqual(['watch-i18n-catalogs.md']);
    expect(await readdir(join(portableRoot, 'evals', 'proposals'))).toEqual(['enforce-biome-config-guardrail.md']);

    const emptyBase = ProjectSnapshotSchema.parse({
      ...snapshot,
      harness: { ...snapshot.harness, commands: [] },
      triggers: [],
      evalProposals: [],
    });

    const hydrated = await importer.buildSnapshotFromDisk(portableRoot, emptyBase);
    expect(hydrated.snapshot.harness.commands).toHaveLength(1);
    expect(hydrated.snapshot.harness.commands[0]?.name).toBe('review-pr');
    expect(hydrated.snapshot.harness.commands[0]?.inputTemplate).toBe('Inspect git diff for DI & i18n issues.');

    expect(hydrated.snapshot.triggers).toHaveLength(1);
    expect(hydrated.snapshot.triggers[0]?.type).toBe('file-watch');
    expect(hydrated.snapshot.triggers[0]?.folderPath).toBe('src/client/lilka/i18n');
    expect(hydrated.snapshot.triggers[0]?.agencyRef).toBe('agency:33333333-3333-4333-8333-333333333302');

    expect(hydrated.snapshot.evalProposals).toHaveLength(1);
    expect(hydrated.snapshot.evalProposals[0]?.title).toBe('Enforce Biome config guardrail');
    expect(hydrated.snapshot.evalProposals[0]?.targetType).toBe('agent_prompt');
    expect(hydrated.snapshot.evalProposals[0]?.targetRef).toBe('agent:22222222-2222-4222-8222-222222222203');
    expect(hydrated.snapshot.evalProposals[0]?.rationale).toContain('NestJS DI');
    expect(hydrated.snapshot.evalProposals[0]?.validationPlan).toContain('nestjs-di-imports');
    expect(hydrated.snapshot.evalProposals[0]?.riskAssessment).toContain('Low risk');

    // Removing the eval proposal on disk records a portable deletion against base snapshot
    await rm(join(portableRoot, 'evals', 'proposals', 'enforce-biome-config-guardrail.md'));
    const afterDelete = await importer.buildSnapshotFromDisk(portableRoot, snapshot);
    expect(afterDelete.snapshot.evalProposals).toHaveLength(0);
    expect(afterDelete.removedResources).toContainEqual({
      kind: 'eval-proposal',
      ref: 'eval-proposal:a1111111-1111-4111-8111-111111111101',
    });

    // Re-projecting with pruneMissing cleans stale commands/triggers when removed from snapshot
    await projection.project(portableRoot, emptyBase, { pruneMissing: true });
    expect(await readdir(join(portableRoot, 'commands')).catch(() => [])).toEqual([]);
    expect(await readdir(join(portableRoot, 'triggers')).catch(() => [])).toEqual([]);
    expect(await readdir(join(portableRoot, 'improvements')).catch(() => [])).toEqual([]);
  });
});
