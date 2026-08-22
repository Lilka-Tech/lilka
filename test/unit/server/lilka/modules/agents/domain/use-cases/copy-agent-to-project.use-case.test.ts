import { describe, expect, it } from 'bun:test';
import { CopyAgentToProjectUseCase } from '@/server/lilka/agents/domain/use-cases/copy-agent-to-project.use-case';

const source = {
  id: 'agent-a',
  scopeProjectId: 'project-a',
  type: 'internal',
  name: 'Agent',
  description: 'desc',
  executionSequence: [{ type: 'model', id: 'model-a' }],
  knowledgeLabIds: ['lab-a'],
  toolCallPermissions: [],
};

describe('CopyAgentToProjectUseCase', () => {
  it('rejects a same-project copy without repairing or mutating membership', async () => {
    let links = 0;
    const useCase = new CopyAgentToProjectUseCase(
      { info: () => undefined, debug: () => undefined } as never,
      { findAgentById: async () => source } as never,
      { linkAgentToProject: async () => links++ } as never,
    );

    await expect(useCase.execute('agent-a' as never, 'project-a' as never)).rejects.toThrow('already belongs');
    expect(links).toBe(0);
  });

  it('compensates the created agent when linking fails', async () => {
    const deleted: string[] = [];
    const useCase = new CopyAgentToProjectUseCase(
      { info: () => undefined, debug: () => undefined } as never,
      {
        findAgentById: async () => source,
        createAgent: async (data: unknown) => ({ ...(data as object), id: 'agent-copy' }),
        deleteAgent: async (id: string) => deleted.push(id),
      } as never,
      {
        linkAgentToProject: async () => {
          throw new Error('link failed');
        },
      } as never,
    );

    await expect(useCase.execute('agent-a' as never, 'project-b' as never)).rejects.toThrow('link failed');
    expect(deleted).toEqual(['agent-copy']);
  });

  it('reuses persistent lineage for retries and coalesces concurrent requests', async () => {
    let mappedId: string | null = null;
    let creates = 0;
    const repository = {
      findAgentById: async (id: string) => (id === 'agent-copy' ? { ...source, id, scopeProjectId: 'project-b' } : source),
      createAgent: async (data: object) => {
        creates++;
        await Bun.sleep(5);
        return { ...data, id: 'agent-copy' };
      },
      deleteAgent: async () => undefined,
    };
    const refs = {
      resolveLocalId: async () => mappedId,
      reserveCopy: async () => ({ ownerToken: 'owner', localId: mappedId }),
      waitForCopy: async () => mappedId,
      releaseCopy: async () => undefined,
      registerMapping: async ({ localId }: { localId: string }) => {
        mappedId = localId;
      },
    };
    const useCase = new CopyAgentToProjectUseCase(
      { info: () => undefined, debug: () => undefined } as never,
      repository as never,
      { linkAgentToProject: async () => undefined } as never,
      refs as never,
    );

    const [first, concurrent] = await Promise.all([
      useCase.execute('agent-a' as never, 'project-b' as never),
      useCase.execute('agent-a' as never, 'project-b' as never),
    ]);
    const retry = await useCase.execute('agent-a' as never, 'project-b' as never);

    expect(first.id).toBe('agent-copy');
    expect(concurrent.id).toBe('agent-copy');
    expect(retry.id).toBe('agent-copy');
    expect(creates).toBe(1);
  });
});
