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
  handlers: [],
};

it('reuses persisted session context after the first message', async () => {
  const conversations = {
    findOne: mock(async () => ({ sessionContext: 'cached context', sessionContextCwd: '/workspace' })),
    update: mock(async () => {}),
  };
  const agentsMd = { read: mock(async () => 'fresh') };
  const service = new SessionContextService(
    createPinoLoggerMock() as any,
    conversations as any,
    { findEnabled: async () => [binding] } as any,
    agentsMd as any,
  );

  const result = await service.resolveForConversation({
    projectId: 'project-1',
    conversationId: 'conv-1',
    isFirstMessage: false,
    payload: { hookEvent: 'SessionStart', projectId: 'project-1', conversationId: 'conv-1', cwd: '/workspace' },
  });

  expect(result).toBe('cached context');
  expect(agentsMd.read).not.toHaveBeenCalled();
});

it('persists AGENTS.md content on the first message', async () => {
  const conversations = {
    findOne: mock(async () => ({ sessionContext: null, updatedAt: new Date(0), portableMetadataUpdatedAt: new Date(0), portableMetadataDirty: false })),
    update: mock(async () => {}),
  };
  const agentsMd = { read: mock(async () => 'AGENTS.md rules') };
  const service = new SessionContextService(
    createPinoLoggerMock() as any,
    conversations as any,
    { findEnabled: async () => [binding] } as any,
    agentsMd as any,
  );

  const result = await service.resolveAndPersist({
    projectId: 'project-1',
    conversationId: 'conv-1',
    payload: { hookEvent: 'SessionStart', projectId: 'project-1', conversationId: 'conv-1', cwd: '/workspace' },
  });

  expect(result).toBe('AGENTS.md rules');
  expect(conversations.update).toHaveBeenCalledWith('conv-1', {
    sessionContext: 'AGENTS.md rules',
    sessionContextCwd: '/workspace',
    updatedAt: expect.any(Date),
    portableMetadataUpdatedAt: new Date(0),
    portableMetadataDirty: false,
  });
});

it('re-resolves session context when workspace cwd changes', async () => {
  const conversations = {
    findOne: mock(async () => ({
      sessionContext: 'cached context',
      sessionContextCwd: '/old',
      updatedAt: new Date(0),
      portableMetadataUpdatedAt: new Date(0),
      portableMetadataDirty: false,
    })),
    update: mock(async () => {}),
  };
  const readAgentsMd = mock(async () => 'new workspace rules');
  const agentsMd = { read: readAgentsMd };
  const service = new SessionContextService(
    createPinoLoggerMock() as any,
    conversations as any,
    { findEnabled: async () => [binding] } as any,
    agentsMd as any,
  );

  const result = await service.resolveForConversation({
    projectId: 'project-1',
    conversationId: 'conv-1',
    isFirstMessage: false,
    payload: { hookEvent: 'SessionStart', projectId: 'project-1', conversationId: 'conv-1', cwd: '/new' },
  });

  expect(result).toBe('new workspace rules');
  expect(readAgentsMd).toHaveBeenCalled();
});
