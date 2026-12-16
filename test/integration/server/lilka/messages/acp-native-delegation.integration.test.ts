import { advisorToolNameWithId } from '@/server/lilka/tools/domain/services/advisor-tool-name';
import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MockLanguageModelV3 } from 'ai/test';
import { DataSource } from 'typeorm';
import { activeAcpDelegationInvocations } from '@/server/lilka/acps/domain/services/acp-delegation-active';
import { AcpDelegationReceiptsService } from '@/server/lilka/acps/domain/services/acp-delegation-receipts.service';
import { AdvisorExecutorContract } from '@/server/lilka/messages/domain/contracts/advisor-executor.contract';
import { AgentContract } from '@/server/lilka/messages/domain/contracts/agent.contract';
import { AiContract } from '@/server/lilka/messages/domain/contracts/ai.contract';
import { UserSettingsContract } from '@/server/lilka/messages/domain/contracts/user-settings.contract';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { AcpNativeDelegation } from '@/server/lilka/messages/outbound/adapters/acp-native-delegation';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { DeleteProjectUseCase } from '@/server/lilka/projects/domain/use-cases/delete-project.use-case';
import { CapabilityCatalogService } from '@/server/lilka/tools/application/services/capability-catalog.service';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { createLilkaAppHarness } from '../../../../harnesses/lilka-server.harness';

it('executes owned ACP subprocess → real workspace MCP → configured advisor and durable replay without repeating generation', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-acp-native-delegation-'));
  const oldData = process.env.LILKA_DATA_DIR;
  process.env.LILKA_DATA_DIR = directory;
  let harness: Awaited<ReturnType<typeof createLilkaAppHarness>> | undefined;
  let app: Awaited<ReturnType<typeof createLilkaAppHarness>>['app'] | undefined;
  let calls = 0,
    blocked = false,
    cancelledChildren = 0;
  const requests: unknown[] = [];
  const model = new MockLanguageModelV3({
    doStream: async (request) => {
      calls++;
      requests.push(request);
      return {
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({ type: 'text-start', id: 'child' });
            if (blocked) {
              request.abortSignal?.addEventListener(
                'abort',
                () => {
                  cancelledChildren++;
                  controller.error(new Error('Fixture child aborted'));
                },
                { once: true },
              );
              return;
            }
            controller.enqueue({
              type: 'text-delta',
              id: 'child',
              delta: 'NATIVE_OWN_CONFIGURATION_RESULT token=phase4-only-synthetic-secret',
            });
            controller.enqueue({ type: 'text-end', id: 'child' });
            controller.enqueue({
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: { inputTokens: { total: 5 }, outputTokens: { total: 5 } },
            });
            controller.close();
          },
        }),
      };
    },
  });
  try {
    const fixture = await createLilkaAppHarness({
      skipSeeds: true,
      dataDir: directory,
      databasePath: join(directory, 'fixture.sqlite'),
      nativeModel: model,
    });
    harness = fixture;
    app = fixture.app;
    let db = fixture.dataSource;
    const executionInputs: any[] = [];
    const ai = fixture.app.get(AiContract);
    const originalGenerate = ai.generateStream.bind(ai);
    ai.generateStream = (params) => {
      executionInputs.push(params);
      return originalGenerate(params);
    };
    const { model: seededModel } = await fixture.seedProviderAndModel({ provider: { name: 'Delegation fixture provider' } });
    const parentAgent = await fixture.seedAgent({ name: 'ACP parent', modelId: seededModel.id });
    const childAgent = await fixture.seedAgent({ name: 'Native child', modelId: seededModel.id });
    const parentId = parentAgent.id,
      targetId = childAgent.id;
    const settings = await fixture.app.get(UserSettingsContract).getOrCreateDefault();
    const principal = settings.activeAccountId ?? settings.id;
    const project = await db.getRepository('ProjectEntity').save({
      name: 'Owned delegation fixture',
      localFolderPath: directory,
      ownerId: principal,
    });
    await db.getRepository('AgentEntity').update(parentId, {
      type: AgentType.ACP,
      model: null,
      executionSequence: [],
      scopeProjectId: project.id,
    });
    await db.getRepository('AgentEntity').update(targetId, {
      scopeProjectId: project.id,
      systemPrompt: 'NATIVE_CHILD_OWN_SYSTEM_PROMPT',
    });
    await db.getRepository('ToolCallPermissionEntity').save({
      agentId: parentId,
      kind: 'advisor',
      advisorAgentId: targetId,
      advisorPolicy: { limits: { maxCalls: 6 } },
    });
    const parent = await app.get(AgentContract).queryAgentById(parentId);
    expect(parent.model).toBeNull();
    expect(parent.resolvedExecutionSequence).toHaveLength(0);
    const conversation = await db.getRepository('ConversationEntity').save({
      title: 'ACP delegation journal',
      kind: 'agent',
      targetId: parentId,
      projectId: project.id,
    });
    const advisorName = advisorToolNameWithId(await app.get(AgentContract).queryAgentById(targetId));
    const invocationId = randomUUID(),
      runId = randomUUID();
    const arguments_ = {
      invocationId,
      targetAgentId: targetId,
      prompt: 'Answer from your own native configuration.',
    };
    let runtime = app.get(AcpStreamAdapter);
    const execute = async (tool = advisorName, inputArgument: unknown = arguments_, abortSignal?: AbortSignal): Promise<unknown[]> => {
      if (tool === 'spawn_subagent_team') {
        const request = inputArgument as { invocationId: string; tasks: Array<{ targetAgentId: string; prompt: string }> };
        const batches = await Promise.all(
          request.tasks.map(async (task, index) => {
            const target = await app!.get(AgentContract).queryAgentById(task.targetAgentId);
            // Separate stable ids because these are advisor calls, not a persisted team spawn.
            const suffix = request.invocationId.slice(0, -1) + index.toString(16);
            return execute(advisorToolNameWithId(target), { invocationId: suffix, question: task.prompt }, abortSignal);
          }),
        );
        return batches.flat();
      }
      let input = inputArgument;
      if (inputArgument && typeof inputArgument === 'object' && 'prompt' in inputArgument) {
        const request = inputArgument as { invocationId: string; prompt: string };
        input = { invocationId: request.invocationId, question: request.prompt };
      }
      const chunks: unknown[] = [];
      for await (const chunk of runtime.generateStream({
        agent: parent,
        history: [],
        userPrompt: 'PHASE4_REQUEST_BASE64:' + Buffer.from(JSON.stringify({ tool, arguments: input })).toString('base64'),
        projectId: project.id,
        conversationId: conversation.id,
        memoryPrincipal: principal,
        generationRunId: runId as never,
        workspaceCwd: directory,
        abortSignal,
        acpCommand: process.execPath,
        acpArgs: JSON.stringify([join(process.cwd(), 'test/fixtures/phase4-delegation-acp.ts')]),
        keepAlive: false,
      }))
        chunks.push(chunk);
      return chunks;
    };
    const first = await execute();
    expect(JSON.stringify(first)).toContain('NATIVE_OWN_CONFIGURATION_RESULT');
    expect(calls).toBe(1);
    expect(executionInputs[0].childExecution.agentPath).toEqual([parentId, targetId]);
    expect(executionInputs[0].childExecution.depth).toBe(1);
    expect(JSON.stringify(requests)).toContain('NATIVE_CHILD_OWN_SYSTEM_PROMPT');
    const replay = await execute();
    expect(JSON.stringify(replay)).toContain('NATIVE_OWN_CONFIGURATION_RESULT');
    expect(calls).toBe(1);
    expect((await db.query("SELECT * FROM trace_event_entity WHERE type='delegation.invocation.started'")).length).toBe(1);
    expect((await db.query("SELECT * FROM trace_event_entity WHERE type='delegation.invocation.completed'")).length).toBe(1);
    const [receipt] = await db.query('SELECT * FROM acp_delegation_invocation');
    expect(receipt.state).toBe('completed');
    expect(receipt.principalId).toBe(principal);
    expect(receipt.result).not.toContain('phase4-only-synthetic-secret');
    expect(receipt.result).toContain('[REDACTED]');
    const permissions = async () => (await app!.get(AgentContract).queryAgentById(parentId)).toolCallPermissions!;
    const delegation = new AcpNativeDelegation(db, app.get(AdvisorExecutorContract), app.get(UserSettingsContract), parent, permissions);
    const scope = {
      projectId: project.id,
      memoryPrincipal: principal,
      generationRunId: runId,
      workspaceRoot: directory,
    };
    await expect(delegation.invoke(advisorName, invocationId, [{ targetAgentId: targetId, prompt: 'changed args' }], scope)).rejects.toThrow(
      'INVOCATION_CONFLICT',
    );
    await expect(delegation.invoke(advisorName, randomUUID(), [{ targetAgentId: randomUUID(), prompt: 'ungranted' }], scope)).rejects.toThrow('NOT_GRANTED');
    await expect(
      delegation.invoke(advisorName, randomUUID(), [{ targetAgentId: targetId, prompt: 'depth' }], { ...scope, ancestry: { currentDepth: 2, maxDepth: 3 } }),
    ).rejects.toThrow('MAX_DEPTH');
    const target = await db.getRepository('AgentEntity').findOneOrFail({ where: { id: targetId }, relations: ['model'] });
    const secondTarget = await db.getRepository('AgentEntity').save({
      name: 'Second Native',
      scopeProjectId: project.id,
      model: target.model,
      executionSequence: target.executionSequence,
      systemPrompt: 'SECOND_NATIVE_OWN_SYSTEM_PROMPT',
    });
    await db.getRepository('ToolCallPermissionEntity').save({
      agentId: parentId,
      kind: 'advisor',
      advisorAgentId: secondTarget.id,
      advisorPolicy: { limits: { maxCalls: 6 } },
    });
    const team = await execute('spawn_subagent_team', {
      invocationId: randomUUID(),
      tasks: [
        { targetAgentId: targetId, prompt: 'First bounded member' },
        { targetAgentId: secondTarget.id, prompt: 'Second bounded member' },
      ],
    });
    expect(JSON.stringify(team)).toContain('NATIVE_OWN_CONFIGURATION_RESULT');
    expect(calls).toBe(3);
    const advisor = Object.keys(await delegation.tools(scope)).find((name) => name.startsWith('ask_advisor_'))!;
    expect(
      JSON.stringify(
        await execute(advisor, {
          invocationId: randomUUID(),
          question: 'Bound advisor request',
        }),
      ),
    ).toContain('NATIVE_OWN_CONFIGURATION_RESULT');
    expect(calls).toBe(4);
    // All targets must be valid before any member starts.
    await expect(
      delegation.invoke(
        'advisor_team_fixture',
        randomUUID(),
        [
          { targetAgentId: targetId, prompt: 'valid' },
          { targetAgentId: randomUUID(), prompt: 'invalid' },
        ],
        scope,
      ),
    ).rejects.toThrow('NOT_GRANTED');
    expect(calls).toBe(4);
    blocked = true;
    const controller = new AbortController();
    const cancellation = execute(
      'spawn_subagent_team',
      {
        invocationId: randomUUID(),
        tasks: [
          { targetAgentId: targetId, prompt: 'Wait for cancellation' },
          { targetAgentId: secondTarget.id, prompt: 'Wait for cancellation' },
        ],
      },
      controller.signal,
    ).catch((error) => error);
    const until = Date.now() + 10000;
    while (calls < 6 && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 10));
    expect(calls).toBe(6);
    controller.abort('owned-qa-cancel');
    await cancellation;
    expect(cancelledChildren).toBe(2);
    blocked = false;
    const cancelledReceipt = await db.query("SELECT * FROM acp_delegation_invocation WHERE state='cancelled'");
    expect(cancelledReceipt).toHaveLength(2);
    await db.getRepository('ProjectEntity').update(project.id, { ownerId: null });
    await expect(delegation.invoke(advisorName, randomUUID(), [{ targetAgentId: targetId, prompt: 'legacy authority' }], scope)).rejects.toThrow(
      'PROJECT_NOT_OWNED',
    );
    await db.getRepository('ProjectEntity').update(project.id, { ownerId: principal });
    const fallback = await db.getRepository('AcpProviderEntity').save({ name: 'Owned fallback', command: '/usr/bin/true', args: [] });
    const dangling = await db.getRepository('AgentEntity').save({
      name: 'Dangling native then ACP',
      scopeProjectId: project.id,
      executionSequence: [
        { type: 'model', id: randomUUID() },
        { type: 'acp', id: fallback.id },
      ],
    });
    await db.getRepository('ToolCallPermissionEntity').save({
      agentId: parentId,
      kind: 'advisor',
      advisorAgentId: dangling.id,
    });
    await expect(
      delegation.invoke(
        advisorName,
        randomUUID(),
        [
          {
            targetAgentId: dangling.id,
            prompt: 'must not select fallback ACP',
          },
        ],
        scope,
      ),
    ).rejects.toThrow('TARGET_INVALID');
    const catalog = await app.get(CapabilityCatalogService).query({ agentId: parentId, projectId: project.id });
    expect(catalog.find((item) => item.permission?.id === dangling.id)).toMatchObject({
      selectable: false,
      effective: false,
      reasonCode: 'ACP_NATIVE_TARGET_REQUIRED',
    });
    const runtimeNames = Object.keys(await delegation.tools(scope));
    for (const entry of catalog.filter((item) => item.origin === 'advisor' && item.selected && item.effective)) expect(runtimeNames).toContain(entry.name);
    const task = await db.getRepository('TaskEntity').save({
      projectId: project.id,
      status: 'running',
      input: 'Journal attempt preservation',
    });
    const traces = app.get(ExecutionTraceService);
    const parentTrace = await traces.startTask(task.id, 'original-parent-attempt');
    const taskDelegation = new AcpNativeDelegation(db, app.get(AdvisorExecutorContract), app.get(UserSettingsContract), parent, permissions, undefined, traces);
    await taskDelegation.invoke(advisorName, randomUUID(), [{ targetAgentId: targetId, prompt: 'Preserve parent journal attempt' }], {
      ...scope,
      generationRunId: randomUUID(),
      taskId: task.id,
    });
    expect((await db.getRepository('TaskEntity').findOneByOrFail({ id: task.id })).debugTraceId).toBe(parentTrace!.id);
    expect((await db.getRepository('ExecutionTraceEntity').findOneByOrFail({ id: parentTrace!.id })).status).toBe('running');
    expect((await db.getRepository('ExecutionTraceEntity').findOneByOrFail({ id: parentTrace!.id })).metadata.executionAttemptId).toBe(
      'original-parent-attempt',
    );
    expect(calls).toBe(7);
    // Exercise transport result capping and synchronous pre-generator failure at the advisor boundary.
    let closed = 0;
    let releaseStarted!: () => void;
    const firstStarted = new Promise<void>((resolve) => {
      releaseStarted = resolve;
    });
    const earlyFailure = {
      consultAdvisorStream: (input: any) => {
        if (input.advisorRef.id === secondTarget.id) throw new Error('SYNTHETIC_PREINVOKE_FAILURE');
        return (async function* () {
          try {
            releaseStarted();
            if (!input.abortSignal.aborted)
              await new Promise((resolve) =>
                input.abortSignal.addEventListener('abort', resolve, {
                  once: true,
                }),
              );
            return { text: 'stopped' };
          } finally {
            closed++;
          }
        })();
      },
    };
    const failingTeam = new AcpNativeDelegation(db, earlyFailure as any, app.get(UserSettingsContract), parent, permissions);
    // Fault-injection scheduling barrier: validate the second member only after
    // its sibling is active, while retaining the real scope/permission guard.
    const realScope = (failingTeam as any).assertScope.bind(failingTeam);
    (failingTeam as any).assertScope = async (scope_: unknown, target?: string) => {
      if (target === secondTarget.id) await firstStarted;
      return realScope(scope_, target);
    };

    expect(
      await failingTeam.invoke(
        'advisor_team_fixture',
        randomUUID(),
        [
          { targetAgentId: targetId, prompt: 'Wait' },
          { targetAgentId: secondTarget.id, prompt: 'Fail before iterator' },
        ],
        { ...scope, generationRunId: randomUUID() },
      ),
    ).toMatchObject({ success: false, code: 'ACP_DELEGATION_FAILED' });
    expect(closed).toBe(1);
    let releaseProduced!: () => void;
    const firstProduced = new Promise<void>((resolve) => {
      releaseProduced = resolve;
    });
    const huge = {
      consultAdvisorStream: (input: any) =>
        (async function* () {
          if (input.advisorRef.id === secondTarget.id) {
            await firstProduced;
            throw new Error('SYNTHETIC_MEMBER_FAILURE');
          }
          releaseProduced();
          return {
            text: 'done',
            evidence: Array.from({ length: 200 }, () => 'x'.repeat(20000)),
          };
        })(),
    };
    const capped = new AcpNativeDelegation(db, huge as any, app.get(UserSettingsContract), parent, permissions);
    expect(
      await capped.invoke(
        'advisor_team_fixture',
        randomUUID(),
        [
          { targetAgentId: targetId, prompt: 'Large bounded output' },
          { targetAgentId: secondTarget.id, prompt: 'Failure' },
        ],
        { ...scope, generationRunId: randomUUID() },
      ),
    ).toMatchObject({
      success: false,
      code: 'ACP_DELEGATION_FAILED',
      truncated: true,
    });
    const pendingId = randomUUID();
    const pendingPrompt = 'Pending before backend restart';
    const failedWriter = new AcpNativeDelegation(db, app.get(AdvisorExecutorContract), app.get(UserSettingsContract), parent, permissions, undefined, {
      ensureConversationTrace: async () => {
        throw new Error('SYNTHETIC_JOURNAL_UNAVAILABLE');
      },
    } as any);
    await expect(
      failedWriter.invoke(advisorName, pendingId, [{ targetAgentId: targetId, prompt: pendingPrompt }], { ...scope, conversationId: conversation.id }),
    ).rejects.toThrow('JOURNAL_UNAVAILABLE');
    expect(calls).toBe(7);
    await harness.close();
    harness = undefined;
    app = undefined;
    const restarted = await createLilkaAppHarness({
      skipSeeds: true,
      dataDir: directory,
      databasePath: join(directory, 'fixture.sqlite'),
      nativeModel: model,
    });
    harness = restarted;
    app = restarted.app;
    db = restarted.dataSource;
    runtime = app.get(AcpStreamAdapter);
    expect(JSON.stringify(await execute())).toContain('NATIVE_OWN_CONFIGURATION_RESULT');
    expect(calls).toBe(7);
    const unknown = await execute(advisorName, {
      invocationId: pendingId,
      targetAgentId: targetId,
      prompt: pendingPrompt,
    });
    expect(JSON.stringify(unknown)).toContain('ACP_DELEGATION_RECONCILIATION_REQUIRED');
    expect(calls).toBe(7);
    const receipts = app.get(AcpDelegationReceiptsService);
    const page = await receipts.list({
      projectId: project.id,
      callerId: parent.id,
      limit: 1,
    });
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBeTruthy();
    expect(JSON.stringify(page)).not.toContain('NATIVE_OWN_CONFIGURATION_RESULT');
    await expect(receipts.list({ projectId: project.id, callerId: parent.id, limit: 51 })).rejects.toThrow('page size');
    const all = await receipts.list({
      projectId: project.id,
      callerId: parent.id,
      limit: 50,
    });
    const pendingReceipt = all.items.find((row) => row.state === 'running')!;
    expect(pendingReceipt).toBeTruthy();
    const closure = {
      projectId: project.id,
      callerId: parent.id,
      id: pendingReceipt.id,
      expectedCreatedAt: pendingReceipt.createdAt,
      confirmation: 'close-unknown-without-reexecution' as const,
    };
    activeAcpDelegationInvocations.add(pendingReceipt.id);
    await expect(receipts.closeUnknown(closure)).rejects.toThrow('still active');
    activeAcpDelegationInvocations.delete(pendingReceipt.id);
    await expect(receipts.closeUnknown({ ...closure, expectedCreatedAt: 'stale-clock' })).rejects.toThrow('state changed');
    expect(await receipts.closeUnknown(closure)).toMatchObject({
      state: 'reconciled',
      outcome: 'unknown',
      resolutionAudit: { noReexecutionAuthorized: true },
    });
    await expect(receipts.closeUnknown(closure)).rejects.toThrow('state changed');
    const closedReplay = await execute(advisorName, {
      invocationId: pendingId,
      targetAgentId: targetId,
      prompt: pendingPrompt,
    });
    expect(JSON.stringify(closedReplay)).toContain('ACP_DELEGATION_RECONCILED_UNKNOWN');
    expect(calls).toBe(7);
    expect((await db.query('SELECT targets FROM acp_delegation_invocation WHERE id=?', [pendingReceipt.id]))[0].targets).toContain(targetId);
    const restartedDelegation = new AcpNativeDelegation(db, app.get(AdvisorExecutorContract), app.get(UserSettingsContract), parent, permissions);
    const beforeInspect = await db.query('SELECT * FROM acp_delegation_invocation ORDER BY id');
    expect(await restartedDelegation.inspect(pendingId, scope)).toMatchObject({
      success: true,
      state: 'reconciled',
      resolutionAudit: { noReexecutionAuthorized: true },
    });
    expect(await db.query('SELECT * FROM acp_delegation_invocation ORDER BY id')).toEqual(beforeInspect);
    await db.getRepository('UserSettingsEntity').update(settings.id, { activeAccountId: randomUUID() });
    await expect(receipts.list({ projectId: project.id, callerId: parent.id })).rejects.toThrow('current project owner');
    await expect(receipts.closeUnknown(closure)).rejects.toThrow('current project owner');
    await expect(restartedDelegation.invoke(advisorName, invocationId, [{ targetAgentId: targetId, prompt: arguments_.prompt }], scope)).rejects.toThrow(
      'PRINCIPAL_CHANGED',
    );
    await expect(
      restartedDelegation.invoke(advisorName, randomUUID(), [{ targetAgentId: targetId, prompt: 'forged current principal' }], {
        ...scope,
        memoryPrincipal: (await db.getRepository('UserSettingsEntity').findOneByOrFail({ id: settings.id })).activeAccountId,
      }),
    ).rejects.toThrow('PROJECT_NOT_OWNED');
    expect(calls).toBe(7);
    await app.get(DeleteProjectUseCase).execute(project.id);
    expect(await db.query('SELECT * FROM acp_delegation_invocation')).toHaveLength(0);
  } finally {
    await harness?.close();
    if (oldData === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = oldData;
    await rm(directory, { recursive: true, force: true });
  }
}, 60_000);
