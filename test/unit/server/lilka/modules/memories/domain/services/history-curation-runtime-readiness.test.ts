import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';

it('requires installed providers and prepared embeddings before memory curation but not standalone Chronicles', async () => {
  let present = false,
    prepared = false,
    lookups = 0;
  const service = new HistoryCurationService(
    { getRepository: () => ({ find: async () => [] }) } as any,
    {} as any,
    {} as any,
    {
      get: () => ({
        resolveInstalled: (backend: string) => {
          lookups++;
          return !present ? null : { backend, embeddingAssetsPresent: backend === 'investigative' ? prepared : undefined };
        },
      }),
    } as any,
    {} as any,
  );
  await expect(service.validateAgency('memory', false)).rejects.toThrow('Install the operational');
  present = true;
  await expect(service.validateAgency('memory', false)).rejects.toThrow('Prepare MemPalace');
  prepared = true;
  await expect(service.validateAgency('memory', false)).rejects.toThrow('Memory Extraction');
  const before = lookups;
  await expect(service.validateAgency('chronicle', false)).rejects.toThrow('Chronicle Curation');
  expect(lookups).toBe(before);
});
