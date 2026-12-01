import { expect, it } from 'bun:test';
import { QueryAcpProvidersUseCase } from '@/server/lilka/acps/domain/use-cases/query-acp-providers.use-case';
import { AcpProviderTools } from '@/server/lilka/tools/outbound/tools/lilka/acp-provider.tools';

const id = '00000000-0000-4000-8000-000000000501';
it('lists only key names and forwards preservation references without reading secrets into tool output', async () => {
  const tools = new Map<string, any>();
  let changes: any;
  const provider = { id, name: 'QA', command: 'qa', envData: { KEY: 'synthetic-secret' } };
  const modules = {
    get: (token: unknown) =>
      token === QueryAcpProvidersUseCase
        ? { execute: async () => [provider] }
        : {
            execute: async (_id: string, data: any) => {
              changes = data;
              return provider;
            },
          },
  };
  const group = new AcpProviderTools({ register: (name: string, tool: any) => tools.set(name, tool) } as any, modules as any);
  group.registerAll();
  const list = await tools.get('list_acp_providers').execute({});
  expect(list[0].envKeys).toEqual(['KEY']);
  expect(JSON.stringify(list)).not.toContain('synthetic-secret');
  const result = await tools.get('update_acp_provider').execute({ id, preserveEnvKeys: ['KEY'] });
  expect(changes).toEqual({ preserveEnvKeys: ['KEY'] });
  expect(JSON.stringify(result)).not.toContain('synthetic-secret');
});
it('clones only with trusted actor and respects active project scope', async () => {
  const tools = new Map<string, any>();
  const calls: unknown[] = [];
  const modules = {
    get: () => ({
      execute: async (projectId: string, actorId: string) => {
        calls.push([projectId, actorId]);
        if (!actorId) throw new Error('AUTHENTICATION_REQUIRED');
        return { id: 'copy', name: 'Copy', ownerId: actorId, secret: 'never-return' };
      },
    }),
  };
  new AcpProviderTools({ register: (name: string, tool: any) => tools.set(name, tool) } as any, modules as any).registerAll();
  const clone = tools.get('clone_local_project');
  await expect(clone.execute({ projectId: id, actorId: 'untrusted' })).rejects.toThrow('AUTHENTICATION_REQUIRED');
  await expect(clone.execute({ projectId: id }, undefined, { projectId: 'different', memoryPrincipal: 'actor' })).rejects.toThrow('PROJECT_SCOPE_MISMATCH');
  const result = await clone.execute({ projectId: id }, undefined, { projectId: id, memoryPrincipal: 'actor' });
  expect(result).toEqual({ id: 'copy', name: 'Copy', localFolderPath: null });
  expect(calls.at(-1)).toEqual([id, 'actor']);
});
