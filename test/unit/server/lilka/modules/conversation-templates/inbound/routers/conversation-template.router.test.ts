import { describe, expect, it, mock } from 'bun:test';
import { ConversationTemplateRouter } from '@/server/lilka/conversation-templates/inbound/routers/conversation-template.router';

describe('ConversationTemplateRouter', () => {
  it('delegates listByProject to QueryTemplatesByProjectUseCase', async () => {
    const templates = [{ id: 'tpl-1', name: 'Test' }];
    const queryUseCase = { execute: mock(() => Promise.resolve(templates)) };
    const router = new ConversationTemplateRouter({} as any, queryUseCase as any, {} as any, {} as any);

    const result = await router.listByProject({ projectId: 'p-1' });

    expect(queryUseCase.execute).toHaveBeenCalledWith('p-1');
    expect(result).toEqual(templates);
  });

  it('delegates create to CreateTemplateUseCase', async () => {
    const created = { id: 'tpl-1', name: 'New' };
    const createUseCase = { execute: mock(() => Promise.resolve(created)) };
    const router = new ConversationTemplateRouter(createUseCase as any, {} as any, {} as any, {} as any);

    const input = { projectId: 'p-1', name: 'New', starterPrompt: 'Hello' };
    const result = await router.create(input);

    expect(createUseCase.execute).toHaveBeenCalledWith(input);
    expect(result).toEqual(created);
  });

  it('delegates delete to DeleteTemplateUseCase', async () => {
    const deleteUseCase = { execute: mock(() => Promise.resolve()) };
    const router = new ConversationTemplateRouter({} as any, {} as any, {} as any, deleteUseCase as any);

    const result = await router.delete({ id: 'tpl-1' });

    expect(deleteUseCase.execute).toHaveBeenCalledWith('tpl-1');
    expect(result).toEqual({ success: true });
  });
});
