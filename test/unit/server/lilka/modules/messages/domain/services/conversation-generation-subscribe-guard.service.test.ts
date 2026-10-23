import { describe, expect, it } from 'bun:test';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { ConversationGenerationSubscribeGuardService } from '@/server/lilka/messages/domain/services/conversation-generation-subscribe-guard.service';
import {
  CONVERSATION_GENERATION_LOST_MESSAGE,
  CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE,
} from '@/server/lilka/messages/domain/services/conversation-orphan.helper';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ConversationGenerationSubscribeGuardService', () => {
  it('allows settled live runs to drain unseen terminal events instead of closing at the guard', async () => {
    let storageReads = 0;
    const service = new ConversationGenerationSubscribeGuardService(
      createPinoLoggerMock() as any,
      {
        findById: async () => {
          storageReads++;
          throw new Error('must use live window');
        },
      } as any,
      { getLiveRun: () => ({ isActive: false, status: 'completed' }) } as unknown as ConversationGenerationRunService,
    );
    expect(await service.prepare('settled-run' as any, 7)).toEqual({ continueLive: true, replay: [] });
    expect(storageReads).toBe(0);
  });

  it('replays restart error for persisted active runs missing from memory', async () => {
    const repo = {
      findById: async () => ({
        id: 'run-1',
        conversationId: '019b96d2-8488-7c5f-9a91-7e39bb11d951',
        agentId: '019b96d2-8488-7c5f-9a91-7e39bb11d952',
        status: 'running',
        error: null,
        startedAt: new Date().toISOString(),
      }),
      update: async () => null,
    };
    const runService = { getLiveRun: () => null } as unknown as ConversationGenerationRunService;
    const service = new ConversationGenerationSubscribeGuardService(createPinoLoggerMock() as any, repo as any, runService);

    const prepared = await service.prepare('run-1' as any);

    expect(prepared.continueLive).toBe(false);
    expect(prepared.replay).toEqual([
      { type: 'generation-interrupted', code: 'runtime_restart', message: CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE, canResend: true },
      { type: 'error', error: CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE },
    ]);
  });

  it('replays persisted terminal error when run is no longer live', async () => {
    const repo = {
      findById: async () => ({
        id: 'run-2',
        conversationId: '019b96d2-8488-7c5f-9a91-7e39bb11d951',
        agentId: '019b96d2-8488-7c5f-9a91-7e39bb11d952',
        status: 'error',
        error: CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE,
        errorCode: 'runtime_restart',
        canResend: true,
        startedAt: new Date().toISOString(),
      }),
      update: async () => null,
    };
    const runService = { getLiveRun: () => null } as unknown as ConversationGenerationRunService;
    const service = new ConversationGenerationSubscribeGuardService(createPinoLoggerMock() as any, repo as any, runService);

    const prepared = await service.prepare('run-2' as any);

    expect(prepared.continueLive).toBe(false);
    expect(prepared.replay).toEqual([
      {
        type: 'generation-interrupted',
        code: 'runtime_restart',
        message: CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE,
        canResend: true,
        interruptedBackend: undefined,
      },
      { type: 'error', error: CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE },
    ]);
  });

  it('returns lost message when run is unknown', async () => {
    const repo = { findById: async () => null, update: async () => null };
    const runService = { getLiveRun: () => null } as unknown as ConversationGenerationRunService;
    const service = new ConversationGenerationSubscribeGuardService(createPinoLoggerMock() as any, repo as any, runService);

    const prepared = await service.prepare('missing-run' as any);

    expect(prepared.continueLive).toBe(false);
    expect(prepared.replay[0]).toEqual({ type: 'error', error: CONVERSATION_GENERATION_LOST_MESSAGE });
  });
});
