import 'reflect-metadata';
import { expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import {
  MEMORY_EXTRACT_STEP_DESCRIPTION,
  MEMORY_EXTRACTION_AGENCY_ID,
  MEMORY_NOTIFICATION_STEP_DESCRIPTION,
  MEMORY_REVIEW_STEP_DESCRIPTION,
  SystemAgenciesSeed,
} from '@/server/lilka/agencies/outbound/seed/system-agencies.seed';
import { OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT } from '@/server/lilka/agents/outbound/seed/memory-manager-agent.prompt';
import { MemoryManagerAgentSeed } from '@/server/lilka/agents/outbound/seed/memory-manager-agent.seed';
import { listCurationSeedReviews, recordCurationSeedReview } from '@/server/lilka/memories/domain/services/curation-seed-review';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { createLilkaSqliteDataSource } from '../../../shared/lilka-sqlite-test-db';

it('does not expose an obsolete version warning after the current prompt matches', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
  }).initialize();
  try {
    const targetId = randomUUID();
    await recordCurationSeedReview(db, {
      targetType: 'agent',
      targetId,
      seedVersion: 'old',
      expected: 'old seed',
      observed: 'custom',
    });
    await recordCurationSeedReview(db, {
      targetType: 'agent',
      targetId,
      seedVersion: 'current',
      expected: 'current seed',
      observed: 'current seed',
    });
    expect(await listCurationSeedReviews(db)).toEqual([]);
    expect(await db.query('SELECT seedVersion FROM curation_seed_review WHERE targetId = ?', [targetId])).toHaveLength(2);
    await recordCurationSeedReview(db, {
      targetType: 'agent',
      targetId,
      seedVersion: 'current',
      expected: 'current seed',
      observed: 'new customization',
    });
    expect((await listCurationSeedReviews(db)).map((row) => row.seedVersion)).toEqual(['current']);
  } finally {
    await db.destroy();
  }
});

it('preserves customized curator prompts, metadata and model choices while recording idempotent review state', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
  }).initialize();
  try {
    expect(await listCurationSeedReviews(db)).toEqual([]);
    const agents = ['Operational Memory Curator', 'Chronicle Curator'].map((name) => ({
      id: randomUUID(),
      name,
      systemPrompt: `Private customized instructions for ${name}`,
      description: 'Custom description',
      model: null,
    }));
    const create = mock(async () => {});
    const update = mock(async () => {});
    const seed = new MemoryManagerAgentSeed(
      { info() {}, warn() {} } as any,
      { execute: async () => agents } as any,
      { execute: create } as any,
      { execute: update } as any,
      db,
    );
    await seed.runBootstrap();
    await seed.runBootstrap();
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    const reviews = await db.query('SELECT * FROM curation_seed_review');
    expect(reviews).toHaveLength(2);
    expect(reviews.every((row: any) => row.reviewRequired === 1)).toBe(true);
    expect(JSON.stringify(reviews)).not.toContain('Private customized');
    expect(reviews.every((row: any) => /^[a-f0-9]{64}$/.test(row.observedHash))).toBe(true);
    const summaries = await listCurationSeedReviews(db);
    expect(summaries).toHaveLength(2);
    expect(Object.keys(summaries[0]!).sort()).toEqual(['seedVersion', 'targetId', 'targetType', 'updatedAt']);
    agents[0]!.systemPrompt = OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT;
    await seed.runBootstrap();
    expect(await db.query('SELECT reviewRequired FROM curation_seed_review WHERE targetId = ?', [agents[0]!.id])).toEqual([{ reviewRequired: 0 }]);
    expect(update).not.toHaveBeenCalled();
    expect(await listCurationSeedReviews(db)).toHaveLength(1);
  } finally {
    await db.destroy();
  }
});

it('does not flag unchanged agency steps because of terminal nodes or presentation order', async () => {
  const projectId = randomUUID();
  const db = await createLilkaSqliteDataSource().initialize();
  try {
    await db.getRepository(ProjectEntity).save({
      id: projectId,
      name: 'Default',
      visibility: ProjectVisibility.PRIVATE,
    });
    const steps = [
      {
        name: 'Classificar evidência selecionada',
        description: MEMORY_REVIEW_STEP_DESCRIPTION,
        maxRetries: 1,
        curationStage: 'classify',
      },
      {
        name: 'Atualizar memória operacional',
        description: MEMORY_EXTRACT_STEP_DESCRIPTION,
        maxRetries: 2,
        curationStage: 'operational',
      },
      {
        name: 'Inbox notification',
        description: MEMORY_NOTIFICATION_STEP_DESCRIPTION,
        maxRetries: 1,
        curationStage: 'summary',
      },
    ]
      .reverse()
      .map((step) => ({ ...step, stepKind: 'normal' }));
    steps.push({
      name: 'Falha',
      description: '',
      maxRetries: 1,
      stepKind: 'fail',
      curationStage: '',
    });
    steps.push({
      name: 'Finalizado',
      description: '',
      maxRetries: 1,
      stepKind: 'final',
      curationStage: '',
    });
    const update = mock(async () => {});
    const seed = new SystemAgenciesSeed(
      { info() {}, warn() {} } as any,
      {
        execute: async () => [
          {
            id: MEMORY_EXTRACTION_AGENCY_ID,
            name: 'Memory Extraction',
            projectId,
          },
        ],
      } as any,
      { execute: async (input: any) => ({ id: 'created-agency', steps: [], ...input }) } as any,
      { findSequenceByAgency: async () => steps, update } as any,
      {} as any,
      {
        execute: async () => [
          {
            id: randomUUID(),
            name: 'Operational Memory Curator',
            type: AgentType.SYSTEM,
          },
        ],
      } as any,
      { execute: async (input: any) => ({ id: 'created-trigger', ...input }) } as any,
      { execute: async () => ({ id: projectId }) } as any,
      db,
    );
    await seed.runBootstrap();
    expect(await listCurationSeedReviews(db)).toEqual([]);
    expect(update).not.toHaveBeenCalled();
    steps[0]!.curationStage = '';
    await seed.runBootstrap();
    expect(await listCurationSeedReviews(db)).toHaveLength(1);
    expect(update).not.toHaveBeenCalled();
  } finally {
    await db.destroy();
  }
});
