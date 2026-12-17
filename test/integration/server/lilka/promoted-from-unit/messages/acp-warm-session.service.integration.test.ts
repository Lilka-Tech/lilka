import { describe, expect, it, mock } from 'bun:test';
import { Test } from '@nestjs/testing';
import { getLoggerToken } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationTargetScopeService } from '@/server/lilka/conversations/domain/services/conversation-target-scope.service';
import { AcpStreamPort } from '@/server/lilka/messages/domain/contracts/acp-stream.port';
import { AgentContract } from '@/server/lilka/messages/domain/contracts/agent.contract';
import { AcpWarmSessionService } from '@/server/lilka/messages/domain/services/acp-warm-session.service';
import { AgentCapabilityResolverService } from '@/server/lilka/messages/domain/services/agent-capability-resolver.service';
import type { AcpLiveConnection } from '@/server/lilka/messages/outbound/adapters/acp-live-connection.type';
import type { AcpDiscoveryResult } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { WorktreeService } from '@/server/lilka/projects/worktrees/domain/services/worktree.service';

const projectId = '11111111-1111-4111-8111-111111111111' as const;
const conversationId = '22222222-2222-4222-8222-222222222222' as const;
const agentId = '33333333-3333-4333-8333-333333333333' as const;

function createPinoLoggerMock() {
  return {
    info: mock(() => {}),
    warn: mock(() => {}),
    error: mock(() => {}),
  };
}

function createFakeConnection(discovery: AcpDiscoveryResult): AcpLiveConnection {
  return {
    acpProcess: { kill: mock(() => {}) } as AcpLiveConnection['acpProcess'],
    rl: { close: mock(() => {}) } as AcpLiveConnection['rl'],
    iterator: (async function* () {})(),
    sessionId: 'sess-1',
    requestId: { current: 0 },
    terminals: new Map(),
    requestContext: { clientCapabilities: {}, terminals: new Map() },
    orchestrationBridge: null,
    workspaceBridge: null,
    stderrOutput: '',
    mcpServerNames: [],
    discovery,
    writeRequest: mock(() => ({ jsonrpc: '2.0', id: 0, method: 'noop' })),
    handleClientRequest: mock(async () => {}),
  };
}

describe('AcpWarmSessionService', () => {
  it('warms Lilka Free with automatic options and refuses manual configuration', async () => {
    const discovery = { ok: true, configOptions: [], modes: null, availableCommands: [] };
    const openConnection = mock(async () => ({}));
    const service = new AcpWarmSessionService(
      { openConnection, closeConnection: async () => {}, toDiscoveryResult: () => discovery } as never,
      { queryAgentById: async () => ({ id: agentId, lilkaFreeRouting: true, acpProvider: { id: 'free', command: 'free' } }) } as never,
      { resolve: async () => ({ skills: [] }) } as never,
      { getOwnerSelection: async () => null } as never,
      createPinoLoggerMock() as never,
      { assertAgentPrewarm: async () => {} } as never,
    );
    try {
      const warm = await service.ensure({ projectId, conversationId, agentId });
      expect(warm.ok).toBe(true);
      expect(openConnection).toHaveBeenCalledTimes(1);
      expect(service.getSnapshot(warm.warmSessionId)?.status).toBe('ready');
      expect(service.getSnapshot('missing' as never)).toBeNull();
      await expect(service.applyConfigOption(warm.warmSessionId, { optionId: 'model', value: 'paid', kind: 'config' })).rejects.toThrow(
        'configurações automáticas',
      );
    } finally {
      service.onModuleDestroy();
    }
  });

  it('warms the selected ACP and its first fallback standby', async () => {
    const discovery = { ok: true, configOptions: [], modes: null, availableCommands: [] };
    const agent = {
      id: agentId,
      resolvedExecutionSequence: [
        { type: 'model', id: 'model', entity: { id: 'model' } },
        ...['a', 'b', 'c'].map((id) => ({ type: 'acp', id, entity: { id, command: id } })),
      ],
    };
    const openConnection = mock(async (params: any) => ({ command: params.acpCommand }));
    const closeConnection = mock(async () => {});
    const service = new AcpWarmSessionService(
      { openConnection, closeConnection, toDiscoveryResult: () => discovery } as never,
      { queryAgentById: async () => agent } as never,
      { resolve: async () => ({ skills: [] }) } as never,
      { getOwnerSelection: async () => null } as never,
      createPinoLoggerMock() as never,
      { assertAgentPrewarm: async () => {}, assertAgentExecution: async () => {} } as never,
    );
    try {
      const scope = { projectId, conversationId, agentId };
      const warm = await service.ensure(scope);
      expect(await service.acquireProvider(warm.warmSessionId, 'model', scope)).toBeUndefined();
      const primary = await service.acquireProvider(warm.warmSessionId, 'a', scope);
      const standby = await service.acquireProvider(warm.warmSessionId, 'b', scope);
      expect(standby).toBeDefined();
      expect(await service.acquireProvider(warm.warmSessionId, 'c', scope)).toBeUndefined();
      expect(openConnection).toHaveBeenCalledTimes(2);
      service.releaseAcquire(primary!.warmSessionId);
      service.releaseAcquire(standby!.warmSessionId);
      await service.release(warm.warmSessionId);
      expect(closeConnection).toHaveBeenCalledTimes(2);
      expect(service.heartbeat(warm.warmSessionId)).toBe(false);
    } finally {
      service.onModuleDestroy();
    }
  });

  it('warms and acquires the first ACP engine in the generic execution sequence', async () => {
    const configured = { kind: 'acp', id: '44444444-4444-4444-8444-444444444444' } as const;
    const discovery: AcpDiscoveryResult = { ok: true, configOptions: [], modes: null, availableCommands: [] };
    const connection = createFakeConnection(discovery);
    const openConnection = mock(async () => connection);
    const agent = {
      id: agentId,
      resolvedExecutionSequence: [{ type: 'acp', id: configured.id, entity: { id: configured.id, name: 'Configured', command: 'configured' } }],
      toolCallPermissions: [],
    } as unknown as AgentEntity;
    const service = new AcpWarmSessionService(
      { openConnection, closeConnection: async () => {}, toDiscoveryResult: () => discovery } as never,
      { queryAgentById: async () => agent } as never,
      { resolve: async () => ({ skills: [] }) } as never,
      { getOwnerSelection: async () => null } as never,
      createPinoLoggerMock() as never,
      { assertAgentPrewarm: async () => {}, assertAgentExecution: async () => {} } as never,
    );
    try {
      const scope = { projectId, conversationId, agentId };
      const warm = await service.ensure(scope);
      expect(warm.status).toBe('ready');
      expect(warm.providerId).toBe(configured.id);
      expect(openConnection.mock.calls[0]?.[0]).toMatchObject({ acpCommand: 'configured' });
      const acquired = await service.acquire(warm.warmSessionId, scope);
      expect(acquired).toBe(connection);
      service.releaseAcquire(warm.warmSessionId);
      agent.resolvedExecutionSequence = [];
      await expect(service.acquire(warm.warmSessionId, scope)).rejects.toThrow('configuration changed');
    } finally {
      service.onModuleDestroy();
    }
  });
  it('ensure creates a ready warm session and reuses it for the same key', async () => {
    const discovery: AcpDiscoveryResult = {
      ok: true,
      configOptions: [{ id: 'model', name: 'Model', type: 'select', currentValue: 'gpt-4', options: [{ value: 'gpt-4', name: 'GPT-4' }] }],
      modes: null,
      availableCommands: [{ name: 'review', description: 'Review changes' }],
    };
    const connection = createFakeConnection(discovery);
    const openConnection = mock(async () => connection);
    const closeConnection = mock(async () => {});

    const agent = {
      id: agentId,
      acpProvider: { id: 'prov-1', name: 'Configured backend', command: 'opencode', args: [], envData: {} },
      resolvedExecutionSequence: [{ type: 'acp', id: 'prov-1', entity: { id: 'prov-1', name: 'Mapped OpenCode', command: 'opencode', args: [], envData: {} } }],
      acpOptions: { model: 'gpt-4' },
      toolCallPermissions: [],
    } as unknown as AgentEntity;

    const service = new AcpWarmSessionService(
      { openConnection, closeConnection, toDiscoveryResult: (conn: AcpLiveConnection) => conn.discovery } as never,
      { queryAgentById: mock(async () => agent) } as never,
      { resolve: mock(async () => ({ skills: [] })) } as never,
      {
        getOwnerSelection: mock(async () => ({ version: 1, members: [] })),
        resolveExecutionPath: mock(async () => '/conversation-worktree'),
      } as never,
      createPinoLoggerMock() as never,
      { assertAgentPrewarm: async () => {}, assertAgentExecution: async () => {} } as never,
    );

    const first = await service.ensure({ projectId, conversationId, agentId, workspaceCwd: '/shared-project-checkout' });
    const second = await service.ensure({ projectId, conversationId, agentId, workspaceCwd: '/shared-project-checkout' });

    expect(first.ok).toBe(true);
    expect(first.status).toBe('ready');
    expect(first.providerName).toBe('Mapped OpenCode');
    expect(agent.acpProvider?.name).toBe('Configured backend');
    expect(first.providerId).toBe('prov-1');
    expect(first).not.toHaveProperty('command');
    expect(first).not.toHaveProperty('envData');
    expect(first.availableCommands).toEqual([{ name: 'review', description: 'Review changes' }]);
    expect(first.warmSessionId).toBe(second.warmSessionId);
    expect(openConnection).toHaveBeenCalledTimes(1);
    expect(openConnection).toHaveBeenCalledWith(expect.objectContaining({ workspaceCwd: '/conversation-worktree' }));

    expect(() => service.assertProviderAvailableForDeletion('prov-1')).toThrow('sessão ativa');
    expect(() => service.assertProviderAvailableForDeletion('other-provider')).not.toThrow();
    const configured = agent.acpProvider;
    agent.acpProvider = null;
    expect(() => service.assertProviderAvailableForDeletion('prov-1')).toThrow('sessão ativa');
    expect(closeConnection).not.toHaveBeenCalled();
    agent.acpProvider = configured;
    const acquired = await service.acquire(first.warmSessionId, { projectId, conversationId, agentId });
    expect(acquired.sessionId).toBe('sess-1');
    await expect(service.releaseForConversation(conversationId)).rejects.toThrow('execução ACP ativa');
    expect(service.heartbeat(first.warmSessionId)).toBe(true);
    service.releaseAcquire(first.warmSessionId);
    await service.releaseForConversation('44444444-4444-4444-8444-444444444444');
    expect(closeConnection).not.toHaveBeenCalled();
    closeConnection.mockImplementationOnce(async () => {
      throw new Error('close failed');
    });
    await expect(service.releaseForConversation(conversationId)).rejects.toThrow('close failed');
    expect(service.heartbeat(first.warmSessionId)).toBe(true);
    closeConnection.mockClear();
    await service.releaseForConversation(conversationId);
    expect(service.heartbeat(first.warmSessionId)).toBe(false);
    expect(closeConnection).toHaveBeenCalledTimes(1);
    expect(() => service.assertProviderAvailableForDeletion('prov-1')).not.toThrow();
    service.onModuleDestroy();
  });

  it('applyConfigOption updates the live session discovery in place without re-warming', async () => {
    const discovery: AcpDiscoveryResult = {
      ok: true,
      configOptions: [
        {
          id: 'model',
          name: 'Model',
          type: 'select',
          currentValue: 'gpt-4',
          options: [
            { value: 'gpt-4', name: 'GPT-4' },
            { value: 'fable', name: 'Claude Fable 5.1' },
          ],
        },
      ],
      modes: null,
      availableCommands: [],
    };
    const connection = createFakeConnection(discovery);
    const openConnection = mock(async () => connection);
    const updatedDiscovery: AcpDiscoveryResult = {
      ok: true,
      configOptions: [
        {
          id: 'model',
          name: 'Model',
          type: 'select',
          currentValue: 'fable',
          options: [
            { value: 'gpt-4', name: 'GPT-4' },
            { value: 'fable', name: 'Claude Fable 5.1' },
          ],
        },
        { id: 'reasoning', name: 'Reasoning', type: 'select', currentValue: 'high', options: [{ value: 'high', name: 'High' }] },
      ],
      modes: null,
      availableCommands: [],
    };
    const applyConfigOptionOnConnection = mock(async (conn: AcpLiveConnection) => {
      conn.discovery = updatedDiscovery;
      return updatedDiscovery;
    });

    const agent = {
      id: agentId,
      acpProvider: { id: 'prov-1', name: 'Backend', command: 'opencode', args: [], envData: {} },
      acpOptions: {},
      toolCallPermissions: [],
    } as unknown as AgentEntity;

    const service = new AcpWarmSessionService(
      {
        openConnection,
        closeConnection: mock(async () => {}),
        toDiscoveryResult: (conn: AcpLiveConnection) => conn.discovery,
        applyConfigOptionOnConnection,
      } as never,
      { queryAgentById: mock(async () => agent) } as never,
      { resolve: mock(async () => ({ skills: [] })) } as never,
      {
        getOwnerSelection: mock(async () => ({ version: 1, members: [] })),
        resolveExecutionPath: mock(async () => '/conversation-worktree'),
      } as never,
      createPinoLoggerMock() as never,
      { assertAgentPrewarm: async () => {}, assertAgentExecution: async () => {} } as never,
    );

    const warm = await service.ensure({ projectId, conversationId, agentId });
    expect(warm.status).toBe('ready');
    expect(warm.configOptions.map((option) => option.id)).toEqual(['model']);

    const snapshot = await service.applyConfigOption(warm.warmSessionId, { optionId: 'model', value: 'fable', kind: 'config' });

    expect(applyConfigOptionOnConnection).toHaveBeenCalledTimes(1);
    expect(applyConfigOptionOnConnection.mock.calls[0]?.[1]).toEqual({ optionId: 'model', value: 'fable', kind: 'config' });
    // The snapshot returns the refreshed, model-specific options; the session was NOT re-opened.
    expect(snapshot.configOptions.map((option) => option.id)).toEqual(['model', 'reasoning']);
    expect(openConnection).toHaveBeenCalledTimes(1);

    service.onModuleDestroy();
  });

  it('invalidates changed instructions and rejects a warm ID from a different execution scope', async () => {
    const discovery: AcpDiscoveryResult = { ok: true, configOptions: [], modes: null, availableCommands: [] };
    const openConnection = mock(async () => createFakeConnection(discovery));
    const closeConnection = mock(async () => {});
    const agent = {
      id: agentId,
      name: 'Agent',
      systemPrompt: 'Before',
      acpProvider: { command: 'owned', args: [], envData: {} },
      toolCallPermissions: [],
    } as unknown as AgentEntity;
    const resolvedSkills: any[] = [];
    const service = new AcpWarmSessionService(
      { openConnection, closeConnection, toDiscoveryResult: (conn: AcpLiveConnection) => conn.discovery } as never,
      { queryAgentById: async () => agent } as never,
      {
        resolve: async (_: string, scope: string) => {
          expect(scope).toBe(projectId);
          return { skills: resolvedSkills };
        },
      } as never,
      { getOwnerSelection: async () => null } as never,
      createPinoLoggerMock() as never,
      { assertAgentPrewarm: async () => {}, assertAgentExecution: async () => {} } as never,
    );
    const scope = { projectId, conversationId, agentId };
    try {
      const first = await service.ensure(scope);
      expect(service.heartbeat(first.warmSessionId)).toBe(true);
      for (const foreign of [
        { ...scope, projectId: conversationId },
        { ...scope, conversationId: projectId },
        { ...scope, agentId: projectId },
      ])
        await expect(service.acquire(first.warmSessionId, foreign)).rejects.toThrow();
      expect(closeConnection).not.toHaveBeenCalled();
      agent.systemPrompt = 'After';
      await expect(Promise.resolve().then(() => (service.acquire as any)(first.warmSessionId, scope))).rejects.toThrow();
      const next = await service.ensure(scope);
      expect(service.heartbeat(first.warmSessionId)).toBe(false);
      expect(next.warmSessionId).not.toBe(first.warmSessionId);
      expect(openConnection).toHaveBeenCalledTimes(2);
      const connection = await (service.acquire as any)(next.warmSessionId, scope);
      expect(connection.sessionId).toBe('sess-1');
      service.releaseAcquire(next.warmSessionId);
      resolvedSkills.push({ id: 'owned-skill', name: 'Skill', description: 'Owned', files: [{ path: 'SKILL.md', content: 'Before' }] });
      const skillSession = await service.ensure(scope);
      expect(skillSession.warmSessionId).not.toBe(next.warmSessionId);
      resolvedSkills[0].files[0].content = 'After';
      await expect(service.acquire(skillSession.warmSessionId, scope)).rejects.toThrow(/configuration changed/);
      const mcpSession = await service.ensure(scope);
      agent.toolCallPermissions = [{ kind: 'mcp', mcp: { name: 'Local MCP', command: 'owned', envData: { CONFIG: 'changed' } } }] as any;
      await expect(service.acquire(mcpSession.warmSessionId, scope)).rejects.toThrow(/configuration changed/);
    } finally {
      service.onModuleDestroy();
    }
  });

  it('defers release while a warm connection is serving a prompt', async () => {
    const connection = createFakeConnection({ ok: true, configOptions: [], modes: null, availableCommands: [] });
    const closeConnection = mock(async () => {});
    const agent = {
      id: agentId,
      acpProvider: { id: 'prov-1', name: 'OpenCode', command: 'opencode', args: [], envData: {} },
      toolCallPermissions: [],
    } as unknown as AgentEntity;
    const service = new AcpWarmSessionService(
      { openConnection: mock(async () => connection), closeConnection, toDiscoveryResult: (conn: AcpLiveConnection) => conn.discovery } as never,
      { queryAgentById: mock(async () => agent) } as never,
      { resolve: mock(async () => ({ skills: [] })) } as never,
      { getOwnerSelection: mock(async () => null) } as never,
      createPinoLoggerMock() as never,
      { assertAgentPrewarm: async () => {}, assertAgentExecution: async () => {} } as never,
    );
    const session = await service.ensure({ projectId, conversationId, agentId });

    await service.acquire(session.warmSessionId, { projectId, conversationId, agentId });
    await service.release(session.warmSessionId);
    expect(() => service.assertProviderAvailableForDeletion('prov-1')).toThrow('sessão ativa');
    expect(closeConnection).not.toHaveBeenCalled();

    service.releaseAcquire(session.warmSessionId);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(closeConnection).toHaveBeenCalledTimes(1);
  });

  it('reopens the warm session when TOOL permissions change', async () => {
    const connection = createFakeConnection({ ok: true, configOptions: [], modes: null, availableCommands: [] });
    const openConnection = mock(async () => connection);
    const closeConnection = mock(async () => {});
    let toolPermissions: Array<{ kind: string; tool?: { name: string } }> = [{ kind: 'tool', tool: { name: 'list_agencies' } }];
    const service = new AcpWarmSessionService(
      { openConnection, closeConnection, toDiscoveryResult: (conn: AcpLiveConnection) => conn.discovery } as never,
      {
        queryAgentById: mock(async () => ({
          id: agentId,
          acpProvider: { id: 'prov-1', name: 'OpenCode', command: 'opencode', args: [], envData: {} },
          toolCallPermissions: toolPermissions,
        })),
      } as never,
      { resolve: mock(async () => ({ skills: [] })) } as never,
      { getOwnerSelection: mock(async () => null) } as never,
      createPinoLoggerMock() as never,
      { assertAgentPrewarm: async () => {}, assertAgentExecution: async () => {} } as never,
    );

    const first = await service.ensure({ projectId, conversationId, agentId });
    toolPermissions = [
      { kind: 'tool', tool: { name: 'list_agencies' } },
      { kind: 'tool', tool: { name: 'read_file' } },
    ];
    const second = await service.ensure({ projectId, conversationId, agentId });

    expect(first.warmSessionId).not.toBe(second.warmSessionId);
    expect(openConnection).toHaveBeenCalledTimes(2);
    expect(closeConnection).toHaveBeenCalledTimes(1);
    await service.release(second.warmSessionId);
  });

  it('reopens the warm session when an attached custom tool revision or readiness changes', async () => {
    const connection = createFakeConnection({ ok: true, configOptions: [], modes: null, availableCommands: [] });
    const openConnection = mock(async () => connection);
    const closeConnection = mock(async () => {});
    const tool = {
      id: 'custom-tool',
      kind: 'custom',
      projectId,
      name: 'Deploy',
      ref: 'deploy',
      runtimeName: 'deploy_local',
      version: '1.0.0',
      digest: 'sha256:one',
      status: 'ready',
    };
    const service = new AcpWarmSessionService(
      { openConnection, closeConnection, toDiscoveryResult: (conn: AcpLiveConnection) => conn.discovery } as never,
      {
        queryAgentById: mock(async () => ({
          id: agentId,
          acpProvider: { id: 'prov-1', name: 'OpenCode', command: 'opencode', args: [], envData: {} },
          toolCallPermissions: [{ kind: 'tool', toolId: tool.id, tool: { ...tool } }],
        })),
      } as never,
      { resolve: mock(async () => ({ skills: [] })) } as never,
      { getOwnerSelection: mock(async () => null) } as never,
      createPinoLoggerMock() as never,
      { assertAgentPrewarm: async () => {}, assertAgentExecution: async () => {} } as never,
    );

    const first = await service.ensure({ projectId, conversationId, agentId });
    tool.digest = 'sha256:two';
    tool.status = 'review-required';
    const second = await service.ensure({ projectId, conversationId, agentId });

    expect(first.warmSessionId).not.toBe(second.warmSessionId);
    expect(openConnection).toHaveBeenCalledTimes(2);
    expect(closeConnection).toHaveBeenCalledTimes(1);
    await service.release(second.warmSessionId);
  });

  it('warms direct chat from the ACP execution sequence without legacy ACP fields', async () => {
    const connection = createFakeConnection({ ok: true, configOptions: [], modes: null, availableCommands: [] });
    const openConnection = mock(async () => connection);
    const agent = {
      id: agentId,
      resolvedExecutionSequence: [
        { type: 'acp', id: 'provider-1', entity: { id: 'provider-1', name: 'Codex ACP', command: 'codex-acp', args: ['serve'], envData: {} } },
      ],
      executionSequence: [{ type: 'acp', id: 'provider-1' }],
      acpProvider: null,
      acpCommand: null,
      toolCallPermissions: [],
    } as unknown as AgentEntity;
    const service = new AcpWarmSessionService(
      { openConnection, closeConnection: mock(async () => {}), toDiscoveryResult: (conn: AcpLiveConnection) => conn.discovery } as never,
      { queryAgentById: mock(async () => agent) } as never,
      { resolve: mock(async () => ({ skills: [] })) } as never,
      { getOwnerSelection: mock(async () => null) } as never,
      createPinoLoggerMock() as never,
      { assertAgentPrewarm: async () => {}, assertAgentExecution: async () => {} } as never,
    );

    const session = await service.ensure({ projectId, conversationId, agentId });

    expect(session.status).toBe('ready');
    expect(openConnection).toHaveBeenCalledWith(expect.objectContaining({ acpCommand: 'codex-acp', acpArgs: JSON.stringify(['serve']) }));
    await service.release(session.warmSessionId);
  });
});

it('injects the real module context and invalidates warm approval changes', async () => {
  const connection = createFakeConnection({ ok: true, configOptions: [], modes: null, availableCommands: [] });
  const openConnection = mock(async () => connection);
  const closeConnection = mock(async () => {});
  let approvals: unknown[] = [{ version: '1.0.0', digest: 'approved', approvedAt: '2026-09-05' }];
  const query = mock(async (sql: string) => (sql.includes('custom_tool_approval') ? approvals : []));
  const module = await Test.createTestingModule({
    providers: [
      AcpWarmSessionService,
      { provide: ConversationTargetScopeService, useValue: { assertAgentPrewarm: async () => {}, assertAgentExecution: async () => {} } },
      { provide: AcpStreamPort, useValue: { openConnection, closeConnection, toDiscoveryResult: (conn: AcpLiveConnection) => conn.discovery } },
      {
        provide: AgentContract,
        useValue: {
          queryAgentById: async () => ({
            id: agentId,
            acpProvider: { id: 'provider', command: 'fixture', args: [], envData: {} },
            toolCallPermissions: [
              {
                kind: 'tool',
                toolId: 'custom',
                tool: {
                  kind: 'custom',
                  name: 'owned_runtime',
                  runtimeName: 'owned_runtime',
                  projectId,
                  ref: 'owned',
                  status: 'ready',
                  version: '1.0.0',
                  digest: 'approved',
                },
              },
            ],
          }),
        },
      },
      { provide: AgentCapabilityResolverService, useValue: { resolve: async () => ({ skills: [] }) } },
      { provide: WorktreeService, useValue: { getOwnerSelection: async () => null } },
      { provide: getLoggerToken(AcpWarmSessionService.name), useValue: createPinoLoggerMock() },
      { provide: DataSource, useValue: { query } },
    ],
  }).compile();
  try {
    const service = module.get(AcpWarmSessionService);
    const first = await service.ensure({ projectId, conversationId, agentId });
    const unchanged = await service.ensure({ projectId, conversationId, agentId });
    expect(unchanged.warmSessionId).toBe(first.warmSessionId);
    approvals = [];
    const revoked = await service.ensure({ projectId, conversationId, agentId });
    expect(revoked.warmSessionId).not.toBe(first.warmSessionId);
    expect(query).toHaveBeenCalled();
    expect(openConnection).toHaveBeenCalledTimes(2);
    expect(closeConnection).toHaveBeenCalledTimes(1);
  } finally {
    await module.close();
  }
});

it('replaces an exited warm transport and never returns a dead busy session to ready', async () => {
  const discovery: AcpDiscoveryResult = { ok: true, configOptions: [], modes: null, availableCommands: [] };
  const connections: Array<{ dead: boolean; discovery: AcpDiscoveryResult }> = [];
  const openConnection = mock(async () => {
    const connection = { dead: false, discovery };
    connections.push(connection);
    return connection;
  });
  const service = new AcpWarmSessionService(
    {
      openConnection,
      closeConnection: async () => {},
      toDiscoveryResult: (connection: (typeof connections)[number]) =>
        connection.dead ? { ...discovery, ok: false, error: 'ACP connection closed' } : discovery,
    } as never,
    { queryAgentById: async () => ({ id: agentId, acpProvider: { id: 'backend', command: 'acp' }, toolCallPermissions: [] }) } as never,
    { resolve: async () => ({ skills: [] }) } as never,
    { getOwnerSelection: async () => null } as never,
    createPinoLoggerMock() as never,
    { assertAgentPrewarm: async () => {}, assertAgentExecution: async () => {} } as never,
  );
  try {
    const scope = { projectId, conversationId, agentId };
    const first = await service.ensure(scope);
    connections[0]!.dead = true;
    const second = await service.ensure(scope);
    expect(second.warmSessionId).not.toBe(first.warmSessionId);
    expect(openConnection).toHaveBeenCalledTimes(2);
    await service.acquire(second.warmSessionId, scope);
    connections[1]!.dead = true;
    expect(() => service.releaseAcquire(second.warmSessionId)).not.toThrow();
    await expect(service.acquire(second.warmSessionId, scope)).rejects.toThrow();
    const third = await service.ensure(scope);
    expect(third.ok).toBe(true);
    expect(openConnection).toHaveBeenCalledTimes(3);
  } finally {
    service.onModuleDestroy();
  }
});

it('warms, reuses, and acquires a global/Home ACP session when projectId is null', async () => {
  const discovery: AcpDiscoveryResult = {
    ok: true,
    configOptions: [{ id: 'model', name: 'Model', type: 'select', currentValue: 'sonnet', options: [{ value: 'sonnet', name: 'Sonnet' }] }],
    modes: null,
    availableCommands: [],
  };
  const connection = createFakeConnection(discovery);
  const openConnection = mock(async () => connection);
  const resolveCapabilities = mock(async () => ({ skills: [] }));
  const getOwnerSelection = mock(async () => null);
  const agent = {
    id: agentId,
    scopeType: 'global',
    scopeProjectId: null,
    acpProvider: { id: 'prov-home', name: 'Home ACP', command: 'claude-acp', args: [], envData: {} },
    toolCallPermissions: [],
  } as unknown as AgentEntity;
  const service = new AcpWarmSessionService(
    { openConnection, closeConnection: async () => {}, toDiscoveryResult: (conn: AcpLiveConnection) => conn.discovery } as never,
    { queryAgentById: async () => agent } as never,
    { resolve: resolveCapabilities } as never,
    { getOwnerSelection } as never,
    createPinoLoggerMock() as never,
    { assertAgentPrewarm: async () => {}, assertAgentExecution: async () => {} } as never,
  );
  try {
    const first = await service.ensure({ projectId: null, conversationId, agentId });
    const second = await service.ensure({ projectId: null, conversationId, agentId });

    expect(first.ok).toBe(true);
    expect(first.status).toBe('ready');
    expect(first.warmSessionId).toBe(second.warmSessionId);
    expect(openConnection).toHaveBeenCalledTimes(1);
    expect(openConnection.mock.calls[0]?.[0]).toMatchObject({ projectId: undefined, workspaceCwd: undefined });
    expect(resolveCapabilities).toHaveBeenCalledWith(agentId, undefined);
    expect(getOwnerSelection).not.toHaveBeenCalled();

    const acquired = await service.acquire(first.warmSessionId, { projectId: null, conversationId, agentId });
    expect(acquired).toBe(connection);
    service.releaseAcquire(first.warmSessionId);
  } finally {
    await service.onModuleDestroy();
  }
});

it('skips FreeResourceReadinessService.checkAcp for non-Lilka-Free ACP providers and preserves single-provider errors', async () => {
  const discovery: AcpDiscoveryResult = {
    ok: true,
    configOptions: [
      {
        id: 'model',
        name: 'Model',
        type: 'select',
        currentValue: 'opencode-go/deepseek-v4.1-flash',
        options: [
          { value: 'opencode-go/deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
          { value: 'opencode-go/iceman-contributor-free', name: 'Iceman Free' },
        ],
      },
    ],
    modes: null,
    availableCommands: [],
  };
  const connection = createFakeConnection(discovery);
  const openConnection = mock(async () => connection);
  const checkAcp = mock(async () => {
    throw new Error('ACP indisponível (quota); must not be called for explicit ACP providers');
  });
  const agent = {
    id: agentId,
    name: 'lilkagent',
    resolvedExecutionSequence: [{ type: 'acp', id: 'prov-opencode', entity: { id: 'prov-opencode', name: 'OpenCode', command: 'opencode', args: ['acp'] } }],
    toolCallPermissions: [],
  } as unknown as AgentEntity;
  const service = new AcpWarmSessionService(
    { openConnection, closeConnection: async () => {}, toDiscoveryResult: (conn: AcpLiveConnection) => conn.discovery } as never,
    { queryAgentById: async () => agent } as never,
    { resolve: async () => ({ skills: [] }) } as never,
    { getOwnerSelection: async () => null } as never,
    createPinoLoggerMock() as never,
    { assertAgentPrewarm: async () => {}, assertAgentExecution: async () => {} } as never,
    undefined,
    undefined,
    { checkAcp, reports: () => [], auditModels: async () => {} } as never,
  );
  try {
    const warm = await service.ensure({ projectId: null, conversationId, agentId });
    expect(warm.ok).toBe(true);
    expect(warm.status).toBe('ready');
    expect(warm.configOptions[0]?.options?.map((o) => o.value)).toContain('opencode-go/iceman-contributor-free');
    expect(checkAcp).not.toHaveBeenCalled();
    expect(openConnection).toHaveBeenCalledTimes(1);

    await service.release(warm.warmSessionId);
    openConnection.mockImplementationOnce(async () => {
      throw new Error('spawn opencode ENOENT');
    });
    await expect(service.ensure({ projectId: null, conversationId, agentId })).rejects.toThrow('spawn opencode ENOENT');
  } finally {
    await service.onModuleDestroy();
  }
});
