import { expect, it } from 'bun:test';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';

it('requires reviewed stage configuration without rewriting legacy agencies', async () => {
  const service = Object.create(HistoryCurationService.prototype);
  const step: any = {
    id: '00000000-0000-4000-8000-000000000001',
    agencyId: '00000000-0000-4000-8000-000000000002',
    name: 'Custom step',
    stepKind: 'normal',
    agent: { model: { supportsTools: true, inputModalities: ['text'] } },
  };
  service.db = { getRepository: () => ({ find: async () => [step] }) };
  service.modules = { get: () => ({ resolveInstalled: () => ({ embeddingAssetsPresent: true }) }) };
  await expect(service.validateAgency('memory', false)).rejects.toThrow('explicit curation stage');
  expect(step.curationStage).toBeUndefined();
  step.curationStage = 'operational';
  expect(await service.validateAgency('memory', false)).toEqual([{ stepId: step.id, agencyId: step.agencyId, stage: 'operational' }]);
  await expect(service.validateAgency('memory', true)).rejects.toThrow('image-capable');
  step.curationStage = 'summary';
  await service.validateAgency('memory', true);
  await expect(service.validateAgency('chronicle', false)).rejects.toThrow('explicit curation stage');
  step.curationStage = 'chronicle';
  await service.validateAgency('chronicle', false);
  await expect(service.validateAgency('memory', false)).rejects.toThrow('explicit curation stage');
});
