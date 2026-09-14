import { expect, it, mock } from 'bun:test';
import { SessionContextService } from '@/server/lilka/system-behaviors/application/services/session-context.service';
import { createPinoLoggerMock } from '../../../../../utils/logger.mock';

const binding = {
  id: 'hook-1',
  projectId: 'project-1',
  behaviorKey: 'session-context' as const,
  event: 'SessionStart' as const,
  kind: 'native' as const,
  name: 'Session start',
  description: '',
  enabled: true,
  handlers: [{ type: 'command', command: '@lilka/session-context', async: false }],
};

it('reuses persisted session context after the first message', async () => {
  const conversations = {
    findOne: mock(async () => ({ sessionContext: 'cached context', sessionContextCwd: '/workspace' })),
    update: mock(async () => {}),
  };
  const commandExecutor = { executeWithOutput: mock(async () => ({ stdout: 'fresh', exitCode: 0 })) };
  const service = new SessionContextService(
    createPinoLoggerMock() as any,
    conversations as any,
    { findEnabled: async () => [binding] } as any,
    commandExecutor as any,
  );

  const result = await service.resolveForConversation({
    projectId: 'project-1',
    conversationId: 'conv-1',
    isFirstMessage: false,
    payload: { hookEvent: 'SessionStart', projectId: 'project-1', conversationId: 'conv-1', cwd: '/workspace' },
  });

  expect(result).toBe('cached context');
  expect(commandExecutor.executeWithOutput).not.toHaveBeenCalled();
});

it('persists merged hook output on the first message', async () => {
  const conversations = {
    findOne: mock(async () => ({ sessionContext: null })),
    update: mock(async () => {}),
  };
  const commandExecutor = { executeWithOutput: mock(async () => ({ stdout: 'AGENTS.md rules', exitCode: 0 })) };
  const service = new SessionContextService(
    createPinoLoggerMock() as any,
    conversations as any,
    { findEnabled: async () => [binding] } as any,
    commandExecutor as any,
  );

  const result = await service.resolveAndPersist({
    projectId: 'project-1',
    conversationId: 'conv-1',
    payload: { hookEvent: 'SessionStart', projectId: 'project-1', conversationId: 'conv-1', cwd: '/workspace' },
  });

  expect(result).toBe('AGENTS.md rules');
  expect(conversations.update).toHaveBeenCalledWith('conv-1', { sessionContext: 'AGENTS.md rules', sessionContextCwd: '/workspace' });
});

it('re-resolves session context when workspace cwd changes', async () => {
  const conversations = {
    findOne: mock(async () => ({ sessionContext: 'cached context', sessionContextCwd: '/old' })),
    update: mock(async () => {}),
  };
  const commandExecutor = { executeWithOutput: mock(async () => ({ stdout: 'new workspace rules', exitCode: 0 })) };
  const service = new SessionContextService(
    createPinoLoggerMock() as any,
    conversations as any,
    { findEnabled: async () => [binding] } as any,
    commandExecutor as any,
  );

  const result = await service.resolveForConversation({
    projectId: 'project-1',
    conversationId: 'conv-1',
    isFirstMessage: false,
    payload: { hookEvent: 'SessionStart', projectId: 'project-1', conversationId: 'conv-1', cwd: '/new' },
  });

  expect(result).toBe('new workspace rules');
  expect(commandExecutor.executeWithOutput).toHaveBeenCalled();
});
