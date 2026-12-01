import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import {
  MEMORY_EXTRACT_STEP_DESCRIPTION,
  MEMORY_NOTIFICATION_STEP_DESCRIPTION,
  MEMORY_REVIEW_STEP_DESCRIPTION,
} from '@/server/lilka/agencies/outbound/seed/system-agencies.seed';
import { OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT } from '@/server/lilka/agents/outbound/seed/memory-manager-agent.prompt';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';

it('requires reviewed stage configuration without rewriting legacy agencies', async () => {
  const service = Object.create(HistoryCurationService.prototype);
  service.history = { setting: async () => ({ chroniclesEnabled: false, policy: { enabled: false }, rules: [] }) } as any;
  const step: any = {
    id: '00000000-0000-4000-8000-000000000001',
    agencyId: '00000000-0000-4000-8000-000000000002',
    name: 'Custom step',
    stepKind: 'normal',
    agent: {
      id: '00000000-0000-4000-8000-000000000090',
      systemPrompt: 'Captured',
      model: {
        id: '00000000-0000-4000-8000-000000000091',
        provider: { id: '00000000-0000-4000-8000-000000000092' },
        name: 'Configured',
        interactionKind: 'generative',
        supportsStreaming: true,
        supportsTools: true,
        inputModalities: ['text'],
      },
    },
  };
  service.db = {
    getRepository: () => ({
      find: async () => [
        step,
        { id: '00000000-0000-4000-8000-000000000080', stepKind: 'final' },
        { id: '00000000-0000-4000-8000-000000000081', stepKind: 'fail' },
      ],
      findOneBy: async () => ({ id: step.agencyId, entryStepId: step.id }),
    }),
  };
  const configured = (images: boolean) =>
    service.validateAgency('memory', images, step.agencyId, null, { type: 'user', id: '00000000-0000-4000-8000-000000000099' });
  service.modules = { get: () => ({ resolveInstalled: () => ({ embeddingAssetsPresent: true }) }) };
  await expect(configured(false)).rejects.toThrow('explicit curation stage');
  expect(step.curationStage).toBeUndefined();
  step.curationStage = 'operational';
  expect(await configured(false)).toMatchObject([
    { stepId: step.id, agencyId: step.agencyId, stage: 'operational', systemPrompt: 'Captured', modelId: step.agent.model.id, entryStepId: step.id },
  ]);
  await expect(configured(true)).rejects.toThrow('image-capable');
  step.curationStage = 'summary';
  await configured(true);
  await expect(configured(false)).resolves.toBeDefined();
});

it('accepts the explicit canonical USER template and blocks customized project prompts', async () => {
  const service = Object.create(HistoryCurationService.prototype);
  service.history = { setting: async () => ({ chroniclesEnabled: false, policy: { enabled: false }, rules: [] }) } as any;
  const agencyId = '00000000-0000-4000-8000-000000000101';
  const stages = ['classify', 'operational', 'summary'];
  const descriptions = [MEMORY_REVIEW_STEP_DESCRIPTION, MEMORY_EXTRACT_STEP_DESCRIPTION, MEMORY_NOTIFICATION_STEP_DESCRIPTION];
  const steps = stages.map((stage, i) => ({
    id: randomUUID(),
    agencyId,
    stepKind: 'normal',
    name: stage,
    curationStage: stage,
    description: descriptions[i],
    agent: {
      id: randomUUID(),
      systemPrompt: OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT,
      model: {
        id: randomUUID(),
        name: 'Configured',
        supportsTools: true,
        supportsStreaming: true,
        interactionKind: 'generative',
        provider: { id: randomUUID() },
      },
    },
  }));
  const projectId = randomUUID();
  service.db = {
    getRepository: (entity: unknown) =>
      entity === AgencyEntity
        ? { findOneBy: async () => ({ id: agencyId, projectId, entryStepId: steps[0].id }) }
        : { find: async () => [...steps, { id: randomUUID(), stepKind: 'final' }, { id: randomUUID(), stepKind: 'fail' }] },
  };
  const execute = () => service.validateAgency('memory', false, agencyId, null, { type: 'user', id: randomUUID() });
  expect(await execute()).toHaveLength(3);
  steps[1].description = 'Custom shared-project instructions';
  await expect(execute()).rejects.toThrow('canonical reviewed prompts');
  steps[1].description = descriptions[1];
  steps[1].agent.systemPrompt = 'Custom project instructions';
  await expect(execute()).rejects.toThrow('canonical reviewed prompts');
});
