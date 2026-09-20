import { describe, expect, it } from 'bun:test';
import { GuideResolverService } from '@/server/lilka/guides/application/guide-resolver.service';
import type { GuideEntity } from '@/server/lilka/guides/domain/entities/guide.entity';

const guide = (overrides: Partial<GuideEntity>): GuideEntity =>
  ({
    id: crypto.randomUUID(),
    projectId: crypto.randomUUID(),
    name: 'Guide',
    description: '',
    kind: 'reference',
    sourceType: 'managed',
    sourcePath: null,
    managedContent: '# Content',
    loading: 'on-demand',
    matchers: {},
    isPublic: true,
    audience: 'all-project-agents',
    isActive: true,
    isProtected: false,
    contentHash: 'hash',
    version: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    bindings: [],
    ...overrides,
  }) as GuideEntity;

describe('GuideResolverService', () => {
  it('injects always and deterministic task, path and tool matches while cataloguing on-demand guides', async () => {
    const guides = [
      guide({ id: 'always', name: 'Instructions', loading: 'always', kind: 'project-instructions' }),
      guide({ id: 'intent', name: 'Deploy', loading: 'on-match', matchers: { intents: ['deploy'] } }),
      guide({ id: 'path', name: 'Infra', loading: 'on-match', matchers: { paths: ['infra/**'] } }),
      guide({ id: 'tool', name: 'Release', loading: 'on-match', matchers: { tools: ['release_service'] } }),
      guide({ id: 'catalog', name: 'Reference', loading: 'on-demand' }),
    ];
    const reads: string[] = [];
    const service = {
      list: async () => guides,
      content: async (item: GuideEntity) => {
        reads.push(item.id);
        return item.managedContent ?? '';
      },
    };
    const bindings = { find: async () => [] };
    const resolver = new GuideResolverService(service as never, bindings as never);

    const result = await resolver.resolve({
      projectId: crypto.randomUUID(),
      prompt: 'Please deploy this',
      paths: ['/workspace/infra/prod/app.yml'],
      tools: ['release_service'],
    });

    expect(result.injected.map((item) => item.id)).toEqual(['always', 'intent', 'path', 'tool']);
    expect(result.injected.find((item) => item.id === 'intent')?.reasons).toEqual(['intent:deploy']);
    expect(result.injected.find((item) => item.id === 'path')?.reasons).toEqual(['path:infra/**']);
    expect(result.injected.find((item) => item.id === 'tool')?.reasons).toEqual(['tool:release_service']);
    expect(result.discoverable.map((item) => item.id)).toEqual(['catalog']);
    expect(result.discoverable[0]).not.toHaveProperty('content');
    expect(reads).toEqual(['always', 'intent', 'path', 'tool']);
  });

  it('blocks before execution when an applicable required guide cannot be read', async () => {
    const required = guide({ name: 'Production runbook', loading: 'on-match', matchers: { tools: ['deploy_service'] } });
    const resolver = new GuideResolverService(
      {
        list: async () => [required],
        content: async () => {
          throw new Error('source missing');
        },
      } as never,
      { find: async () => [] } as never,
    );

    await expect(resolver.resolve({ projectId: required.projectId, tools: ['deploy_service'] })).rejects.toThrow(
      'Required guide unavailable: Production runbook: source missing',
    );
  });

  it('lets an agent binding elevate an on-demand guide to required', async () => {
    const available = guide({ loading: 'on-demand', isPublic: false, audience: 'selected-agents' });
    const resolver = new GuideResolverService(
      { list: async () => [available], content: async () => 'bound content' } as never,
      { find: async () => [{ guideId: available.id, agentId: 'agent', alwaysLoadForAgent: true }] } as never,
    );

    const result = await resolver.resolve({ projectId: available.projectId, agentId: 'agent' });
    expect(result.injected[0]).toMatchObject({ id: available.id, required: true });
  });
});
