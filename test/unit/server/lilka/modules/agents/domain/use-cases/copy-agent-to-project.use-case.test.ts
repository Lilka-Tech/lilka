import { describe, expect, it } from 'bun:test';
import { getMetadataArgsStorage } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CopyAgentToProjectUseCase } from '@/server/lilka/agents/domain/use-cases/copy-agent-to-project.use-case';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';

const source = {
  id: 'agent-a',
  scopeProjectId: 'project-a',
  type: 'internal',
  name: 'Agent',
  description: 'desc',
  systemPrompt: 'Project assistant',
  temperature: 0.3,
  contextStrategy: 'compaction',
  acpOptions: { mode: 'code' },
  model: { id: 'model-a' },
  executionSequence: [{ type: 'model', id: 'model-a' }],
  resolvedExecutionSequence: [{ type: 'model', id: 'model-a', entity: {} }],
  knowledgeLabIds: ['lab-a'],
  toolCallPermissions: [],
};

describe('CopyAgentToProjectUseCase', () => {
  it('uses create policy, clears ACP secrets and keeps only global portable permissions', async () => {
    let created: Record<string, unknown> | undefined;
    const sourceWithDependencies = {
      ...source,
      acpEnv: 'TOKEN=source-secret',
      toolCallPermissions: [
        { kind: 'tool', toolId: 'builtin', tool: { kind: 'builtin', projectId: null } },
        { kind: 'tool', toolId: 'custom-source', tool: { kind: 'custom', projectId: 'project-a' } },
        { kind: 'skill', skillId: 'skill-global', skill: { originProjectId: null } },
        { kind: 'skill', skillId: 'skill-source', skill: { originProjectId: 'project-a' } },
        { kind: 'mcp', mcpId: 'mcp-source', mcp: { originProjectId: 'project-a' } },
      ],
    };
    const useCase = new CopyAgentToProjectUseCase(
      { info: () => undefined } as never,
      { findAgentById: async () => sourceWithDependencies, findByProjectId: async () => [] } as never,
      {
        execute: async (input: Record<string, unknown>) => {
          created = input;
          return { ...input, id: 'agent-copy' };
        },
      } as never,
    );

    const copied = await useCase.execute('agent-a' as never, 'project-b' as never);

    expect(created).toMatchObject({
      type: 'internal',
      name: 'Agent',
      description: 'desc',
      systemPrompt: 'Project assistant',
      temperature: 0.3,
      contextStrategy: 'compaction',
      acpOptions: { mode: 'code' },
      model: { id: 'model-a' },
      executionSequence: source.executionSequence,
      scopeProjectId: 'project-b',
      scopeType: 'project',
    });
    expect(created?.acpEnv).toBeNull();
    expect(created?.knowledgeLabIds).toEqual([]);
    expect(copied.copyReport).toMatchObject({
      copiedPermissionCount: 2,
      omittedProjectPermissionCount: 3,
      skillDependencies: { cloned: [], reused: [], omitted: [{ sourceId: 'skill-source' }] },
    });
    expect(created?.toolCallPermissions).toEqual([
      { kind: 'tool', toolId: 'builtin', mcpId: undefined, skillId: undefined },
      { kind: 'skill', toolId: undefined, mcpId: undefined, skillId: 'skill-global' },
    ]);
  });

  it.each(
    Object.values(ExecutionStrategy),
  )('carries %s and the decision model reference, mode, and policy across the project boundary (CRP-28)', async (executionStrategy) => {
    let created: Record<string, unknown> | undefined;
    const sourceWithDecision = {
      ...source,
      executionStrategy,
      decisionModelId: 'decision-model-a',
      decisionMode: 'authority',
      decisionPolicy: { minConfidence: 0.9, domains: ['tool_routing'] },
    };
    const useCase = new CopyAgentToProjectUseCase(
      { info: () => undefined } as never,
      { findAgentById: async () => sourceWithDecision, findByProjectId: async () => [] } as never,
      {
        execute: async (input: Record<string, unknown>) => {
          created = input;
          return { ...input, id: 'agent-copy' };
        },
      } as never,
    );

    await useCase.execute('agent-a' as never, 'project-b' as never);

    expect(created).toMatchObject({
      executionStrategy,
      decisionModelId: 'decision-model-a',
      decisionMode: 'authority',
      decisionPolicy: { minConfidence: 0.9, domains: ['tool_routing'] },
    });
  });

  it('carries a null decision model as none, without inventing a default backend', async () => {
    let created: Record<string, unknown> | undefined;
    const useCase = new CopyAgentToProjectUseCase(
      { info: () => undefined } as never,
      {
        findAgentById: async () => ({ ...source, decisionModelId: null, decisionMode: 'none', decisionPolicy: null }),
        findByProjectId: async () => [],
      } as never,
      {
        execute: async (input: Record<string, unknown>) => {
          created = input;
          return { ...input, id: 'agent-copy' };
        },
      } as never,
    );

    await useCase.execute('agent-a' as never, 'project-b' as never);

    expect(created).toMatchObject({ decisionModelId: null, decisionMode: 'none', decisionPolicy: null, executionStrategy: null });
  });

  it('does not carry credentials in legacy ACP launch fields, options or prompt text', async () => {
    const secret = 'QA_CLONE_SECRET_SENTINEL';
    let created: Record<string, unknown> | undefined;
    const useCase = new CopyAgentToProjectUseCase(
      { info: () => undefined } as never,
      {
        findAgentById: async () => ({
          ...source,
          acpCommand: 'runner --password ' + secret,
          acpArgs: '--api-key=' + secret,
          acpOptions: { mode: 'code', token: secret },
          systemPrompt: 'Review the project. token=' + secret,
        }),
        findByProjectId: async () => [],
      } as never,
      {
        execute: async (input: Record<string, unknown>) => {
          created = input;
          return { ...input, id: 'agent-copy' };
        },
      } as never,
    );
    const copy = await useCase.execute('agent-a' as never, 'project-b' as never);
    expect(JSON.stringify(created)).not.toContain(secret);
    expect(created?.acpCommand).toBeNull();
    expect(created?.acpArgs).toBeNull();
    expect(created?.acpOptions).toEqual({ mode: 'code' });
    expect(created?.systemPrompt).toContain('Review the project.');
    expect(copy.copyReport?.resetFields).toEqual(expect.arrayContaining(['acpCommand', 'acpArgs', 'acpOptions', 'systemPrompt']));
  });

  it('clones selected project skills and reports unselected dependencies as omitted', async () => {
    let created: Record<string, unknown> | undefined;
    const sourceWithSkills = {
      ...source,
      toolCallPermissions: [
        { kind: 'skill', skillId: '00000000-0000-4000-8000-000000000011', skill: { name: 'Selected', originProjectId: 'project-a' } },
        { kind: 'skill', skillId: '00000000-0000-4000-8000-000000000012', skill: { name: 'Omitted', originProjectId: 'project-a' } },
      ],
    };
    const useCase = new CopyAgentToProjectUseCase(
      { info: () => undefined } as never,
      { findAgentById: async () => sourceWithSkills, findByProjectId: async () => [] } as never,
      {
        execute: async (input: Record<string, unknown>) => {
          created = input;
          return { ...input, id: 'agent-copy' };
        },
      } as never,
      undefined,
      undefined,
      undefined,
      { getRepository: () => ({ findOneBy: async () => null }) } as never,
      {
        execute: async () => ({ id: '00000000-0000-4000-8000-000000000021', name: 'Selected', originProjectId: 'project-b' }),
      } as never,
    );

    const copied = await useCase.execute('agent-a' as never, 'project-b' as never, {
      selectedProjectSkillIds: ['00000000-0000-4000-8000-000000000011' as never],
    });

    expect(created?.toolCallPermissions).toEqual([{ kind: 'skill', skillId: '00000000-0000-4000-8000-000000000021' }]);
    expect(copied.copyReport?.skillDependencies).toEqual({
      cloned: [{ sourceId: '00000000-0000-4000-8000-000000000011', targetId: '00000000-0000-4000-8000-000000000021', name: 'Selected' }],
      reused: [],
      omitted: [{ sourceId: '00000000-0000-4000-8000-000000000012', name: 'Omitted' }],
    });
  });

  it('rejects a missing fallback before reserving or creating a clone', async () => {
    let creates = 0;
    let reservations = 0;
    const useCase = new CopyAgentToProjectUseCase(
      { info: () => undefined } as never,
      {
        findAgentById: async () => ({
          ...source,
          executionSequence: [...source.executionSequence, { type: 'acp', id: 'missing-acp' }],
          resolvedExecutionSequence: [{ type: 'model', id: 'model-a', entity: {} }],
        }),
        findByProjectId: async () => [],
      } as never,
      {
        execute: async () => {
          creates++;
          return { id: 'invalid-copy' };
        },
      } as never,
      undefined,
      {
        resolveLocalId: async () => null,
        reserveCopy: async () => {
          reservations++;
          return { ownerToken: 'token' };
        },
        registerMapping: async () => undefined,
      } as never,
    );
    await expect(useCase.execute('agent-a' as never, 'project-b' as never)).rejects.toThrow('backend');
    expect(creates).toBe(0);
    expect(reservations).toBe(0);
  });

  it('rejects a same-project copy without repairing or mutating membership', async () => {
    let links = 0;
    const useCase = new CopyAgentToProjectUseCase(
      { info: () => undefined, debug: () => undefined } as never,
      { findAgentById: async () => source } as never,
      { execute: async () => ({}) } as never,
      { linkAgentToProject: async () => links++ } as never,
    );

    await expect(useCase.execute('agent-a' as never, 'project-a' as never)).rejects.toThrow('already belongs');
    expect(links).toBe(0);
  });

  it('compensates membership and the created agent when lineage registration fails', async () => {
    const deleted: string[] = [];
    const unlinked: string[] = [];
    const released: unknown[][] = [];
    const repository = {
      findAgentById: async () => source,
      deleteAgent: async (id: string) => deleted.push(id),
      findByProjectId: async () => [],
    };
    const useCase = new CopyAgentToProjectUseCase(
      { info: () => undefined, debug: () => undefined } as never,
      repository as never,
      { execute: async (data: unknown) => ({ ...(data as object), id: 'agent-copy' }) } as never,
      {
        unlinkAgentFromAllProjects: async (id: string) => unlinked.push(id),
      } as never,
      {
        resolveLocalId: async () => null,
        reserveCopy: async () => ({ ownerToken: 'owner' }),
        registerMapping: async () => {
          throw new Error('mapping failed');
        },
        releaseCopy: async (...args: unknown[]) => {
          released.push(args);
        },
      } as never,
    );

    await expect(useCase.execute('agent-a' as never, 'project-b' as never)).rejects.toThrow('mapping failed');
    expect(unlinked).toEqual(['agent-copy']);
    expect(deleted).toEqual(['agent-copy']);
    expect(released).toEqual([['project-b', 'copy-agent:agent-a', 'owner']]);
  });

  it('carries only advisor allow-list entries that exist in the target project (matched by name)', async () => {
    let created: Record<string, unknown> | undefined;
    const sourceWithAdvisors = {
      ...source,
      toolCallPermissions: [
        { kind: 'advisor', advisorAgentId: 'advisor-1' },
        { kind: 'advisor', advisorAgentId: 'advisor-2' },
      ],
    };
    const advisorsById: Record<string, { id: string; name: string }> = {
      'advisor-1': { id: 'advisor-1', name: 'Researcher' },
      'advisor-2': { id: 'advisor-2', name: 'OnlyInSource' },
    };
    const useCase = new CopyAgentToProjectUseCase(
      { info: () => undefined } as never,
      {
        findAgentById: async (id: string) => (id === 'agent-a' ? sourceWithAdvisors : advisorsById[id]),
        // Target project has a "Researcher" (matches advisor-1) but not "OnlyInSource".
        findByProjectId: async () => [{ id: 'target-researcher', name: 'Researcher' }],
      } as never,
      {
        execute: async (input: Record<string, unknown>) => {
          created = input;
          return { ...input, id: 'agent-copy' };
        },
      } as never,
    );

    const copy = await useCase.execute('agent-a' as never, 'project-b' as never);

    const advisorPerms = ((created?.toolCallPermissions ?? []) as Array<{ kind: string; advisorAgentId?: string }>).filter((p) => p.kind === 'advisor');
    expect(advisorPerms).toEqual([{ kind: 'advisor', advisorAgentId: 'target-researcher' }]);
    expect(copy.copyReport?.resetFields).toEqual(expect.arrayContaining(['advisorPermissions']));
  });

  it('drops an advisor whose target name is ambiguous (duplicate agents in target project)', async () => {
    let created: Record<string, unknown> | undefined;
    const sourceWithAdvisors = { ...source, toolCallPermissions: [{ kind: 'advisor', advisorAgentId: 'advisor-1' }] };
    const useCase = new CopyAgentToProjectUseCase(
      { info: () => undefined } as never,
      {
        findAgentById: async (id: string) => (id === 'agent-a' ? sourceWithAdvisors : { id: 'advisor-1', name: 'Reviewer' }),
        // Two agents named "Reviewer" in the target → ambiguous, cannot remap by name.
        findByProjectId: async () => [
          { id: 't1', name: 'Reviewer' },
          { id: 't2', name: 'Reviewer' },
        ],
      } as never,
      {
        execute: async (input: Record<string, unknown>) => {
          created = input;
          return { ...input, id: 'agent-copy' };
        },
      } as never,
    );

    const copy = await useCase.execute('agent-a' as never, 'project-b' as never);

    const advisorPerms = ((created?.toolCallPermissions ?? []) as Array<{ kind: string }>).filter((p) => p.kind === 'advisor');
    expect(advisorPerms).toEqual([]);
    expect(copy.copyReport?.resetFields).toEqual(expect.arrayContaining(['advisorPermissions']));
  });

  it('does not reset advisor permissions when the source has no advisors', async () => {
    let created: Record<string, unknown> | undefined;
    const useCase = new CopyAgentToProjectUseCase(
      { info: () => undefined } as never,
      { findAgentById: async () => source, findByProjectId: async () => [] } as never,
      {
        execute: async (input: Record<string, unknown>) => {
          created = input;
          return { ...input, id: 'agent-copy' };
        },
      } as never,
    );

    const copy = await useCase.execute('agent-a' as never, 'project-b' as never);

    const advisorPerms = ((created?.toolCallPermissions ?? []) as Array<{ kind: string }>).filter((p) => p.kind === 'advisor');
    expect(advisorPerms).toEqual([]);
    expect(copy.copyReport?.resetFields).not.toContain('advisorPermissions');
  });

  it('reuses persistent lineage for retries and coalesces concurrent requests', async () => {
    let mappedId: string | null = null;
    let creates = 0;
    const repository = {
      findAgentById: async (id: string) => (id === 'agent-copy' ? { ...source, id, scopeProjectId: 'project-b' } : source),
      findByProjectId: async () => [],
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
      { execute: async (data: object) => repository.createAgent(data) } as never,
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

describe('destination capability mappings', () => {
  for (const kind of ['tool', 'mcp', 'skill'] as const) {
    it(
      kind === 'skill' ? 'never reuses a project skill ID when cloning is unavailable' : `resolves a ${kind} to a new owned destination ID and reports it`,
      async () => {
        const sourceId = `${kind}-a`;
        const targetId = `${kind}-b`;
        const permission = {
          kind,
          [`${kind}Id`]: sourceId,
          [kind]: kind === 'tool' ? { projectId: 'project-a', kind: 'custom', ref: 'tool:portable' } : { originProjectId: 'project-a' },
        };
        let created: Record<string, unknown> | undefined;
        const lookups: unknown[] = [];
        const useCase = new CopyAgentToProjectUseCase(
          { info() {} } as never,
          { findAgentById: async () => ({ ...source, toolCallPermissions: [permission] }), findByProjectId: async () => [] } as never,
          {
            execute: async (input: Record<string, unknown>) => {
              created = input;
              return { ...input, id: 'copy' };
            },
          } as never,
          undefined,
          {
            resolveLocalId: async () => null,
            reserveCopy: async () => ({ ownerToken: 'owner' }),
            resolveMappedLocalId: async (project: string, ref: string) => {
              expect(project).toBe('project-b');
              expect(ref).toBe(kind === 'tool' ? 'tool:portable' : `${kind}:${sourceId}`);
              return targetId;
            },
            registerMapping: async () => undefined,
          } as never,
          undefined,
          {
            getRepository: () => ({
              findOneBy: async (where: unknown) => {
                lookups.push(where);
                return { id: targetId };
              },
            }),
          } as never,
        );
        const copy = await useCase.execute('agent-a' as never, 'project-b' as never);
        expect(created?.toolCallPermissions).toEqual(
          kind === 'skill'
            ? []
            : [
                {
                  kind,
                  toolId: kind === 'tool' ? targetId : undefined,
                  mcpId: kind === 'mcp' ? targetId : undefined,
                  skillId: undefined,
                },
              ],
        );
        expect(lookups).toEqual(kind === 'skill' ? [] : [{ id: targetId, [kind === 'tool' ? 'projectId' : 'originProjectId']: 'project-b' }]);
        expect(copy.copyReport?.remappedPermissions).toEqual(kind === 'skill' ? [] : [{ kind, sourceId, targetId }]);
        expect(copy.copyReport?.omittedProjectPermissionCount).toBe(kind === 'skill' ? 1 : 0);
      },
    );
  }

  it('omits stale or foreign mappings and releases reservation when lookup fails', async () => {
    for (const result of ['missing', 'source', 'foreign', 'error']) {
      let creates = 0;
      let released = 0;
      const useCase = new CopyAgentToProjectUseCase(
        { info() {} } as never,
        {
          findAgentById: async () => ({ ...source, toolCallPermissions: [{ kind: 'mcp', mcpId: 'mcp-a', mcp: { originProjectId: 'project-a' } }] }),
          findByProjectId: async () => [],
        } as never,
        {
          execute: async (input: Record<string, unknown>) => {
            creates++;
            expect(input.toolCallPermissions).toEqual([]);
            return { ...input, id: 'copy' };
          },
        } as never,
        undefined,
        {
          resolveLocalId: async () => null,
          reserveCopy: async () => ({ ownerToken: 'owner' }),
          resolveMappedLocalId: async () => {
            if (result === 'error') throw Error('lookup failed');
            return result === 'missing' ? null : result === 'source' ? 'mcp-a' : 'mcp-foreign';
          },
          registerMapping: async () => undefined,
          releaseCopy: async () => {
            released++;
          },
        } as never,
        undefined,
        { getRepository: () => ({ findOneBy: async () => null }) } as never,
      );
      if (result === 'error') {
        await expect(useCase.execute('agent-a' as never, 'project-b' as never)).rejects.toThrow('lookup failed');
        expect(creates).toBe(0);
        expect(released).toBe(1);
      } else {
        const copy = await useCase.execute('agent-a' as never, 'project-b' as never);
        expect(copy.copyReport?.omittedProjectPermissionCount).toBe(1);
      }
    }
  });
});

it('requires an explicit copy policy when an AgentEntity column or relation is added', () => {
  const policies = {
    id: 'new',
    type: 'normalize',
    name: 'unique-redacted',
    description: 'redacted',
    behaviorKey: 'null',
    systemPrompt: 'redacted',
    acpCommand: 'portable-or-null',
    acpArgs: 'portable-or-null',
    acpEnv: 'null',
    acpOptions: 'redacted',
    executionSequence: 'validate-copy',
    toolUseMode: 'copy',
    skillUseMode: 'copy',
    mcpUseMode: 'copy',
    toolExecutionMode: 'copy',
    model: 'global-reference',
    fallbackModelIds: 'derive',
    acpProvider: 'global-reference',
    fallbackAcpProviderIds: 'derive',
    scopeType: 'project',
    scopeProjectId: 'destination',
    temperature: 'copy',
    topP: 'copy',
    presencePenalty: 'copy',
    frequencyPenalty: 'copy',
    reasoningEffort: 'copy',
    contextStrategy: 'copy',
    injectSkillMarkdown: 'copy',
    injectKnowledgeContext: 'copy',
    decisionModelId: 'global-reference',
    decisionMode: 'copy',
    executionStrategy: 'copy',
    decisionPolicy: 'copy',
    cognitivePolicy: 'deep-copy-global-engine-references',
    toolCallPermissions: 'new-owned-mapped-rows',
    knowledgeLabIds: 'empty',
    knowledgeLabBindings: 'empty',
  };
  const storage = getMetadataArgsStorage();
  const persisted = [...storage.columns, ...storage.relations].filter((item) => item.target === AgentEntity).map((item) => item.propertyName);
  expect([...new Set(persisted)].sort()).toEqual(Object.keys(policies).sort());
});

it('CRU-08 copies explicit cognitive policy independently without enabling a legacy backend', async () => {
  const cognitivePolicy = {
    version: 1,
    controller: 'closed',
    routes: { loop: { engines: [{ kind: 'decision', id: '00000000-0000-4000-8000-000000000001' }] } },
    memory: { scopes: ['project'] },
  };
  let created: Record<string, unknown> | undefined;
  const useCase = new CopyAgentToProjectUseCase(
    { info: () => undefined } as never,
    { findAgentById: async () => ({ ...source, cognitivePolicy }), findByProjectId: async () => [] } as never,
    {
      execute: async (input: Record<string, unknown>) => {
        created = input;
        return { ...input, id: 'copy' };
      },
    } as never,
  );
  await useCase.execute('agent-a' as never, 'project-b' as never);
  expect(created?.cognitivePolicy).toEqual(cognitivePolicy);
  expect(created?.cognitivePolicy).not.toBe(cognitivePolicy);
  expect(created?.decisionModelId).toBeNull();
  const copied = created?.cognitivePolicy as typeof cognitivePolicy;
  copied.memory.scopes.length = 0;
  expect(cognitivePolicy.memory.scopes).toEqual(['project']);
});
