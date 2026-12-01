import { describe, expect, it } from 'bun:test';
import { Test } from '@nestjs/testing';
import { DesktopHealthController } from '@/server/lilka/desktop-health.controller';
import { LocalBootstrapState } from '@/server/shared/database/local-bootstrap-state.service';
import { DatabaseReadinessService } from '@/server/shared/modules/runtime/database-readiness.service';
import { RuntimeLivenessService } from '@/server/shared/modules/runtime/runtime-liveness.service';

describe('DesktopHealthController readiness', () => {
  it('waits for completed bootstrap and the initialized database through Nest injection', async () => {
    let initialized = false;
    const module = await Test.createTestingModule({
      controllers: [DesktopHealthController],
      providers: [
        LocalBootstrapState,
        { provide: DatabaseReadinessService, useValue: { isInitialized: () => initialized } },
        { provide: RuntimeLivenessService, useValue: { snapshot: () => ({ activeGenerations: 0, eventLoopLagMs: 0 }) } },
      ],
    }).compile();
    try {
      const controller = module.get(DesktopHealthController);
      const state = module.get(LocalBootstrapState);
      expect(controller.health().database).toBe('starting');
      initialized = true;
      expect(controller.health().database).toBe('starting');
      state.markComplete();
      expect(controller.health().database).toBe('ready');
      initialized = false;
      expect(controller.health().database).toBe('starting');
      expect(controller.health().liveness).toEqual({ activeGenerations: 0, eventLoopLagMs: 0 });
    } finally {
      await module.close();
    }
  });
});
