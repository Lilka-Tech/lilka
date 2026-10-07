import 'reflect-metadata';
import { expect, it, mock } from 'bun:test';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';

it('requires configured curation agencies and never looks up an external memory runtime', async () => {
  const lookup = mock(() => {
    throw new Error('External runtime lookup is forbidden');
  });
  const service = new HistoryCurationService(
    { getRepository: () => ({ find: async () => [], findOneBy: async () => ({ id: '00000000-0000-4000-8000-000000000101' }) }) } as any,
    {} as any,
    {} as any,
    { get: lookup } as any,
    {} as any,
  );
  await expect(
    service.validateAgency('memory', false, '00000000-0000-4000-8000-000000000101', null, { type: 'user', id: '00000000-0000-4000-8000-000000000099' }),
  ).rejects.toThrow('flat explicit agency graph');
  await expect(service.validateAgency('chronicle', false)).rejects.toThrow('Chronicle Curation');
  expect(lookup).not.toHaveBeenCalled();
});
