import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import { Test } from '@nestjs/testing';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryStorePathService } from '@/server/lilka/memories/domain/services/memory-store-path.service';

describe('memory path dependency injection', () => {
  it('uses the configured root through Nest dependency injection', async () => {
    const module = await Test.createTestingModule({
      providers: [MemoryStorePathService, { provide: 'LILKA_MEMORY_USER_ROOT', useValue: '/tmp/qa-memory-injected' }],
    }).compile();
    try {
      expect(
        module
          .get(MemoryStorePathService)
          .resolveDataDir({ backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: 'qa-user' } }),
      ).toBe('/tmp/qa-memory-injected/qa-user/ai-memory');
    } finally {
      await module.close();
    }
  });
  it('boots without an explicit root provider', async () => {
    const module = await Test.createTestingModule({ providers: [MemoryStorePathService] }).compile();
    try {
      expect(module.get(MemoryStorePathService)).toBeInstanceOf(MemoryStorePathService);
    } finally {
      await module.close();
    }
  });
});
