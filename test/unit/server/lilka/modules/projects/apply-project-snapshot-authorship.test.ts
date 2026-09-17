import { describe, expect, it } from 'bun:test';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';

const projectId = '00000000-0000-4000-8000-000000000001';
const authorId = '11111111-1111-4111-8111-111111111111';

function createInstance() {
  const savedMessages: any[] = [];
  const instance = Object.create(ApplyProjectSnapshotUseCase.prototype) as any;
  instance.refs = {
    resolveMappedLocalId: async () => null,
    registerMapping: async () => undefined,
    findMappedHarnessRef: async () => null,
  };
  instance.conversations = {
    createConversation: async (payload: any) => ({ id: 'conversation-1', ...payload }),
    updateConversation: async (id: string, payload: any) => ({ id, ...payload }),
  };
  instance.messages = {
    find: async () => [],
    findOneBy: async () => null,
    create: (data: any) => data,
    save: async (data: any) => {
      const row = { id: `message-${savedMessages.length + 1}`, ...data };
      savedMessages.push(row);
      return row;
    },
  };
  return { instance, savedMessages };
}

describe('ApplyProjectSnapshotUseCase authorship import (round-trip)', () => {
  it('persists embedded authorship on imported conversation messages', async () => {
    const { instance, savedMessages } = createInstance();
    const source = {
      ref: 'conversation:authored',
      title: 'Authored chat',
      kind: 'agent',
      surface: 'chat',
      updatedAt: '2026-01-01T00:00:00.000Z',
      messages: [
        {
          ref: 'message:authored',
          role: 'user',
          content: 'hello',
          authorId,
          authorName: 'Ada Lovelace',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    };

    await instance.importConversation(projectId, source, new Map<string, string>());

    expect(savedMessages).toHaveLength(1);
    expect(savedMessages[0]).toMatchObject({ actorUserId: authorId, authorName: 'Ada Lovelace' });
  });

  it('keeps foreign authorship frozen (no rewrite) and defaults missing authorship to null', async () => {
    const { instance, savedMessages } = createInstance();
    const source = {
      ref: 'conversation:mixed',
      title: 'Mixed authorship',
      kind: 'agent',
      surface: 'chat',
      updatedAt: '2026-01-01T00:00:00.000Z',
      messages: [
        { ref: 'message:foreign', role: 'user', content: 'from another install', authorId, authorName: 'Remote User', createdAt: '2026-01-01T00:00:00.000Z' },
        { ref: 'message:legacy', role: 'user', content: 'no authorship', createdAt: '2026-01-01T00:00:00.000Z' },
      ],
    };

    await instance.importConversation(projectId, source, new Map<string, string>());

    expect(savedMessages[0]).toMatchObject({ actorUserId: authorId, authorName: 'Remote User' });
    expect(savedMessages[1]).toMatchObject({ actorUserId: null, authorName: null });
  });
});
