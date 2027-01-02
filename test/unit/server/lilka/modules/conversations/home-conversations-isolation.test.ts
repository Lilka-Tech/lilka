import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HomeDotAgentsConversationService } from '@/server/lilka/conversations/application/services/home-dotagents-conversation.service';
import { QueryConversationsUseCase } from '@/server/lilka/conversations/domain/use-cases/query-conversations.use-case';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import type { UUID } from '@/server/shared/types/uuid';

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe('Home conversations isolation (~/.agents only)', () => {
  it('queries strictly findAllHome() and syncs ~/.agents when scope is home, never leaking project conversations', async () => {
    let synced = false;
    let findAllHomeCalled = false;
    let findAllCalled = false;

    const projectConv = { id: '11111111-1111-4111-8111-111111111101', projectId: 'proj-lilka', title: 'Lilka project chat' };
    const homeConv = { id: '22222222-2222-4222-8222-222222222201', projectId: null, title: 'Home chat from ~/.agents' };

    const useCase = new QueryConversationsUseCase(
      { info: () => {}, warn: () => {} } as never,
      {
        findAll: async () => {
          findAllCalled = true;
          return [projectConv, homeConv];
        },
        findAllHome: async () => {
          findAllHomeCalled = true;
          return [homeConv];
        },
        findAllByProjectId: async () => [projectConv],
      } as never,
      {
        syncFromUserAgentsDir: async () => {
          synced = true;
        },
      } as never,
    );

    const result = await useCase.execute({ scope: 'home' });
    expect(synced).toBe(true);
    expect(findAllHomeCalled).toBe(true);
    expect(findAllCalled).toBe(false);
    expect(result).toHaveLength(1);
    expect(result[0]?.title).toBe('Home chat from ~/.agents');
  });

  it('hydrates and projects Home conversations exclusively inside the user ~/.agents root and ignores project-scoped rows', async () => {
    const userRoot = await mkdtemp(join(tmpdir(), 'lilka-home-agents-'));
    tempDirs.push(userRoot);

    const homeConvId = '33333333-3333-4333-8333-333333333301' as UUID;
    const convDir = join(userRoot, 'agents', 'lilkagent', 'conversations');
    await mkdir(convDir, { recursive: true });
    await writeFile(
      join(convDir, 'welcome-home.md'),
      `---\nid: ${homeConvId}\ntitle: "Welcome Home"\ncreated_at: 2026-12-15T10:00:00.000Z\nupdated_at: 2026-12-15T10:01:00.000Z\n---\n\n# Welcome Home\n\n## User\n\nOi Home!\n\n## Assistant\n\nOlá!\n`,
      'utf8',
    );

    const storedConversations = new Map<string, Record<string, unknown>>();
    const storedMessages: Array<Record<string, unknown>> = [];

    const service = new HomeDotAgentsConversationService(
      { info: () => {}, warn: () => {} } as never,
      {
        findOne: async ({ where }: { where: { id: string } }) => storedConversations.get(where.id) ?? null,
        create: (data: Record<string, unknown>) => data,
        save: async (row: Record<string, unknown>) => {
          storedConversations.set(String(row.id), row);
          return row;
        },
      } as never,
      {
        find: async () => [{ id: 'agent-global-1', name: 'Lilkagent', scopeProjectId: null }],
        findOne: async () => ({ id: 'agent-global-1', name: 'Lilkagent', scopeProjectId: null }),
      } as never,
      {
        count: async ({ where }: { where: { conversationId: string } }) => storedMessages.filter((m) => m.conversationId === where.conversationId).length,
        find: async ({ where }: { where: { conversationId: string } }) => storedMessages.filter((m) => m.conversationId === where.conversationId),
        create: (data: Record<string, unknown>) => data,
        save: async (rows: Array<Record<string, unknown>>) => {
          storedMessages.push(...rows);
          return rows;
        },
      } as never,
    );

    await service.syncFromUserAgentsDir({ force: true, rootOverride: userRoot });
    expect(storedConversations.has(homeConvId)).toBe(true);
    expect(storedConversations.get(homeConvId)?.projectId).toBeNull();
    expect(storedMessages).toHaveLength(2);

    // Projecting a project-scoped conversation must be a no-op under ~/.agents.
    const projConvId = '44444444-4444-4444-8444-444444444401' as UUID;
    storedConversations.set(projConvId, {
      id: projConvId,
      title: 'Project Secret Chat',
      projectId: 'proj-lilka',
      kind: ConversationKind.AGENT,
      surface: ConversationSurface.CHAT,
      targetName: 'Lilkagent',
    });
    await service.projectHomeConversation(projConvId, userRoot);
    let leakedExists = true;
    try {
      await readFile(join(convDir, 'project-secret-chat.md'), 'utf8');
    } catch {
      leakedExists = false;
    }
    expect(leakedExists).toBe(false);
  });

  it('persists and rehydrates settled state in Home ~/.agents markdown files', async () => {
    const userRoot = await mkdtemp(join(tmpdir(), 'lilka-home-settled-'));
    tempDirs.push(userRoot);

    const settledId = '55555555-5555-4555-8555-555555555501' as UUID;
    const storedConversations = new Map<string, Record<string, unknown>>([
      [
        settledId,
        {
          id: settledId,
          title: 'Finished Home Chat',
          projectId: null,
          kind: ConversationKind.AGENT,
          surface: ConversationSurface.CHAT,
          targetName: 'Lilkagent',
          settled: true,
          createdAt: new Date('2026-12-15T10:00:00.000Z'),
          updatedAt: new Date('2026-12-15T10:05:00.000Z'),
        },
      ],
    ]);

    const service = new HomeDotAgentsConversationService(
      { info: () => {}, warn: () => {} } as never,
      {
        findOne: async ({ where }: { where: { id: string } }) => storedConversations.get(where.id) ?? null,
        create: (data: Record<string, unknown>) => data,
        save: async (row: Record<string, unknown>) => {
          storedConversations.set(String(row.id), row);
          return row;
        },
      } as never,
      {
        find: async () => [{ id: 'agent-global-1', name: 'Lilkagent', scopeProjectId: null }],
        findOne: async () => ({ id: 'agent-global-1', name: 'Lilkagent', scopeProjectId: null }),
      } as never,
      {
        count: async () => 0,
        find: async () => [],
        create: (data: Record<string, unknown>) => data,
        save: async (rows: Array<Record<string, unknown>>) => rows,
      } as never,
    );

    await service.projectHomeConversation(settledId, userRoot);
    const written = await readFile(join(userRoot, 'agents', 'lilkagent', 'conversations', 'finished-home-chat.md'), 'utf8');
    expect(written).toContain('settled: true');

    storedConversations.clear();
    await service.syncFromUserAgentsDir({ force: true, rootOverride: userRoot });
    expect(storedConversations.get(settledId)?.settled).toBe(true);
  });
});
