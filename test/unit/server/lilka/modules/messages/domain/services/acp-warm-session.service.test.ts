import { describe, expect, it, mock } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AcpWarmSessionService } from '@/server/lilka/messages/domain/services/acp-warm-session.service';
import type { AcpLiveConnection } from '@/server/lilka/messages/outbound/adapters/acp-live-connection.type';
import type { AcpDiscoveryResult } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';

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
    discovery,
    writeRequest: mock(() => ({ jsonrpc: '2.0', id: 0, method: 'noop' })),
    handleClientRequest: mock(async () => {}),
  };
}

describe('AcpWarmSessionService', () => {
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
      acpProvider: { id: 'prov-1', name: 'OpenCode', command: 'opencode', args: [], envData: {} },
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
    );

    const first = await service.ensure({ projectId, conversationId, agentId, workspaceCwd: '/shared-project-checkout' });
    const second = await service.ensure({ projectId, conversationId, agentId, workspaceCwd: '/shared-project-checkout' });

    expect(first.ok).toBe(true);
    expect(first.status).toBe('ready');
    expect(first.availableCommands).toEqual([{ name: 'review', description: 'Review changes' }]);
    expect(first.warmSessionId).toBe(second.warmSessionId);
    expect(openConnection).toHaveBeenCalledTimes(1);
    expect(openConnection).toHaveBeenCalledWith(expect.objectContaining({ workspaceCwd: '/conversation-worktree' }));

    const acquired = service.acquire(first.warmSessionId);
    expect(acquired.sessionId).toBe('sess-1');
    service.releaseAcquire(first.warmSessionId);

    await service.release(first.warmSessionId);
    expect(closeConnection).toHaveBeenCalledTimes(1);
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
    );
    const session = await service.ensure({ projectId, conversationId, agentId });

    service.acquire(session.warmSessionId);
    await service.release(session.warmSessionId);
    expect(closeConnection).not.toHaveBeenCalled();

    service.releaseAcquire(session.warmSessionId);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(closeConnection).toHaveBeenCalledTimes(1);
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
    );

    const session = await service.ensure({ projectId, conversationId, agentId });

    expect(session.status).toBe('ready');
    expect(openConnection).toHaveBeenCalledWith(expect.objectContaining({ acpCommand: 'codex-acp', acpArgs: JSON.stringify(['serve']) }));
    await service.release(session.warmSessionId);
  });
});
