import { expect, spyOn, test } from 'bun:test';
import * as childProcess from 'node:child_process';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { OperationalResultView, parseOperationalResult } from '@/client/lilka/components/molecules/AgentMsg/OperationalResultView';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentRouter } from '@/server/lilka/agents/inbound/routers/agent.router';
import { McpConnectionContract } from '@/server/lilka/mcps/domain/contracts/mcp-connection.contract';
import { AcpStreamPort } from '@/server/lilka/messages/domain/contracts/acp-stream.port';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { withoutSystem2 } from '@/server/shared/modules/ai/system2-execution-policy';
import { createProductionOperationalHarness, operationalPrompts } from '../../../fixtures/cognitive-runtime/production-operational-harness';

test('S1OA-26..31 public persisted agent executes MCP, bounded filesystem, Git and project knowledge', async () => {
  const h = await createProductionOperationalHarness();
  const generative = spyOn(h.app.get(GenerateConversationStreamUseCase), 'execute');
  const external = spyOn(h.app.get(AcpStreamPort), 'generateStream');
  const openExternal = spyOn(h.app.get(AcpStreamPort), 'openConnection');
  const nodeSpawn = spyOn(childProcess, 'spawn');
  const nodeExec = spyOn(childProcess, 'exec');
  const bunSpawn = spyOn(Bun, 'spawn');
  try {
    const before = await h.db.getRepository(AgentEntity).findOneByOrFail({ id: h.agent.id });
    const preview = await h.app.get(AgentRouter).queryAgentEffectiveRuntime({
      agentId: h.agent.id,
      projectId: h.projectId,
      userPrompt: operationalPrompts[0],
    });
    const loopPreview = preview.operations.find((operation) => operation.operation === 'loop')!;
    expect(preview.capabilitySetHashStatus).toBe('available');
    expect(loopPreview.argumentCoverage.capabilities?.length).toBeGreaterThan(0);
    expect(JSON.stringify(loopPreview.argumentCoverage)).toContain('input_required');
    expect(loopPreview.completionProbabilityThreshold).toBe(0.5);
    expect(h.stub.requests).toEqual([]);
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
    expect((loopPreview.contract as any).wire).toEqual((results[0]!.persisted.closedTrace[0]!.contract as any).wire);
    expect(results[0]!.persisted.closedTrace.every((entry) => entry.kind !== 'decision' || Boolean(entry.engine?.configuredEngineId && entry.questionId))).toBe(
      true,
    );
    expect(h.mcpCalls).toEqual([
      { tool: 'read_identity', args: {} },
      { tool: 'read_tickets', args: { accountName: 'current-user' } },
    ]);
    const outputs = results.map(({ assistant }) => JSON.stringify(assistant?.content));
    expect(outputs[0]).toContain('LILKA-101');
    expect(outputs[0]).toContain('LILKA-102');
    const native = parseOperationalResult(results[0]!.assistant!.content as string)!;
    const markup = renderToStaticMarkup(createElement(OperationalResultView, { result: native }));
    expect(markup).toContain('<table>');
    expect(markup).toContain('<th>Ticket</th>');
    expect(markup).toContain('<td>LILKA-101</td>');
    expect(native.outcomes.find((outcome) => outcome.kind === 'collection')).toMatchObject({
      rows: [
        { key: 'LILKA-101', summary: 'Validate System 1' },
        { key: 'LILKA-102', summary: 'Inspect closed runtime' },
      ],
    });
    expect(JSON.stringify(native)).not.toContain('assignee');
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
    expect(generative).not.toHaveBeenCalled();
    expect(external).not.toHaveBeenCalled();
    expect(openExternal).not.toHaveBeenCalled();
    expect(nodeExec).not.toHaveBeenCalled();
    expect(nodeSpawn.mock.calls.every(([command]) => command === 'git')).toBe(true);
    expect(new Set(bunSpawn.mock.calls.map(([command]) => (Array.isArray(command) ? command : command.cmd)?.[0]))).toEqual(new Set(['git']));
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
    await h.db.getRepository(AgentEntity).update(h.agent.id, {
      cognitivePolicy: {
        ...h.policy,
        toolFilter: { ...h.policy.toolFilter, denyAll: true },
      },
    });
    const denied = await h.app.get(AgentRouter).queryAgentEffectiveRuntime({
      agentId: h.agent.id,
      projectId: h.projectId,
      userPrompt: operationalPrompts[0],
    });
    expect(denied.toolFilter?.denyAll).toBe(true);
    expect(denied.operations.find((operation) => operation.operation === 'loop')?.capabilityScope.denyAll).toBe(true);
    expect(denied.operations.find((operation) => operation.operation === 'loop')?.argumentCoverage.capabilities).toEqual([]);
  } finally {
    for (const spy of [generative, external, openExternal, nodeSpawn, nodeExec, bunSpawn]) spy.mockRestore();
    await h.close();
  }
}, 120_000);
