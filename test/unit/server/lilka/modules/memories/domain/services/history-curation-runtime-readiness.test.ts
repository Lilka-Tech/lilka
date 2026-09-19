import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';

it('requires installed ai-memory before memory curation while standalone Chronicles does not require a memory runtime', async () => {
  let present = false;
  const lookups: string[] = [];
  const service = new HistoryCurationService(
    { getRepository: () => ({ find: async () => [] }) } as any,
    {} as any,
    {} as any,
    {
      get: () => ({
        resolveInstalled: (backend: string) => {
          lookups.push(backend);
          return present ? { backend } : null;
        },
      }),
    } as any,
    {} as any,
  );
  await expect(service.validateAgency('memory', false)).rejects.toThrow('Install the ai-memory runtime');
  present = true;
  await expect(service.validateAgency('memory', false)).rejects.toThrow('Memory Extraction');
  expect(lookups).toEqual(['operational', 'operational']);
  const before = [...lookups];
  await expect(service.validateAgency('chronicle', false)).rejects.toThrow('Chronicle Curation');
  expect(lookups).toEqual(before);
});
