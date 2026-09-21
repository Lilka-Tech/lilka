import { expect, test } from 'bun:test';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { McpConnectionContract } from '@/server/lilka/mcps/domain/contracts/mcp-connection.contract';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { withoutSystem2 } from '@/server/shared/modules/ai/system2-execution-policy';
import { createProductionOperationalHarness, operationalPrompts } from '../../../fixtures/cognitive-runtime/production-operational-harness';

test('S1OA-26..31 public persisted agent executes MCP, bounded filesystem, Git and project knowledge', async () => {
  const h = await createProductionOperationalHarness();
  try {
    const before = await h.db.getRepository(AgentEntity).findOneByOrFail({ id: h.agent.id });
    const results = [];
    for (const prompt of operationalPrompts) results.push(await h.run(prompt));
    expect(
      results.map(({ run }) => ({
        status: run?.status,
        error: run?.error ?? null,
      })),
    ).toEqual([
      { status: 'completed', error: null },
      { status: 'completed', error: null },
      { status: 'completed', error: null },
      { status: 'completed', error: null },
    ]);
    expect(new Set(results.map(({ persisted }) => persisted.effectivePolicyHash)).size).toBe(1);
    expect(new Set(results.map(({ persisted }) => persisted.capabilitySetHash)).size).toBe(1);
    expect(results.every(({ persisted }) => Boolean(persisted.effectivePolicyHash && persisted.capabilitySetHash))).toBe(true);
    expect(results.map(({ persisted }) => persisted.closedTrace.at(-1)?.outcome)).toEqual(['done', 'done', 'done', 'done']);
    expect(h.mcpCalls).toEqual([
      { tool: 'read_identity', args: {} },
      { tool: 'read_tickets', args: { accountName: 'current-user' } },
    ]);
    const outputs = results.map(({ assistant }) => JSON.stringify(assistant?.content));
    expect(outputs[0]).toContain('LILKA-101');
    expect(outputs[0]).toContain('LILKA-102');
    expect(outputs[1]).toContain('/nested/regression-target');
    expect(outputs[1]).not.toContain('outside-link');
    expect(outputs[2]).toContain('tracked.txt');
    expect(results[2]!.gitAfter).toBe(results[2]!.gitBefore);
    expect(outputs[3]).toContain(h.source.id);
    expect(outputs[3]).toContain('1235');
    expect(outputs[3]).not.toContain('Bananas');
    expect(results.every(({ persisted }) => persisted.closedTrace.some((entry) => entry.kind === 'effect'))).toBe(true);
    expect(h.stub.modelRequests).toEqual([]);
    expect(h.generativeCalls).toEqual([]);
    expect(new Set(h.processes.map(({ command, args }) => JSON.stringify([command, ...args])))).toEqual(
      new Set([
        JSON.stringify(['git', '--no-optional-locks', '-c', 'core.fsmonitor=false', 'status']),
        JSON.stringify(['git', 'worktree', 'list', '--porcelain']),
        JSON.stringify(['git', 'for-each-ref', '--sort=refname', '--format=%(refname)', 'refs/heads', 'refs/remotes']),
      ]),
    );
    expect(h.requests.filter((url) => /chat\/completions|responses|:1234\//.test(url))).toEqual([]);
    expect(h.requests.every((url) => h.allowedRequestUrls.includes(url))).toBe(true);
    expect(await h.db.getRepository(AgentEntity).findOneByOrFail({ id: h.agent.id })).toEqual(before);
    const connection = h.app.get(McpConnectionContract);
    await expect(withoutSystem2(() => connection.callTool(h.mcp.id, 'opaque_reader', {}))).rejects.toThrow('opaque_mcp_tool');
    await expect(withoutSystem2(() => h.app.get(BashAdapter).runBashWithArgs('git', ['status', '--short']))).rejects.toThrow('opaque_process_execution');
    await expect(withoutSystem2(() => h.app.get(BashAdapter).runBashWithArgs('node', ['-e', 'process.exit(0)']))).rejects.toThrow('opaque_process_execution');
    await connection.disconnect(h.mcp.id);
    expect(connection.canExecuteWithoutGeneration?.(h.mcp.id, 'read_tickets')).toBe(false);
  } finally {
    await h.close();
  }
}, 120_000);
