import { describe, expect, it } from 'bun:test';
import { jsonSchema } from '@ai-sdk/provider-utils';
import { ConflictException, ForbiddenException, UnprocessableEntityException } from '@nestjs/common';
import type { ConversationGenerationRunEntity } from '@/server/lilka/messages/domain/entities/conversation-generation-run.entity';
import type { ConversationGenerationRunRepository } from '@/server/lilka/messages/domain/repositories/conversation-generation-run.repository';
import { ClosedExecutionCheckpointService } from '@/server/lilka/messages/domain/services/closed-execution-checkpoint.service';
import { SystemOneCheckpointService } from '@/server/lilka/messages/domain/services/system-one-checkpoint.service';
import { SystemOneEngineAdapter, type SystemOnePendingInput } from '@/server/lilka/messages/outbound/adapters/system-one-engine.adapter';
import type { UUID } from '@/server/shared/types/uuid';

const id = '9e4b1f9f-64d4-46f7-b57a-b5d774d06425' as UUID;
const owner = 'f1b36b2d-9735-492b-a25e-df6b513df631' as UUID;
const schema = { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false };
const pending: SystemOnePendingInput = {
  requestId: 'request-1',
  toolCallId: 'call-1',
  toolName: 'file_read',
  schema,
  observations: [{ toolCallId: 'call-0', toolName: 'ping', ok: true, result: 'pong' }],
  completedEffectFingerprints: [JSON.stringify(['ping', {}])],
};

function fixture() {
  const run = { id, status: 'running', checkpointVersion: 0, closedCheckpoint: null } as unknown as ConversationGenerationRunEntity;
  const repository = {
    findById: async () => run,
    update: async (_id: UUID, change: Partial<ConversationGenerationRunEntity>) => {
      Object.assign(run, change);
      return run;
    },
    claimClosedCheckpoint: async (_id: UUID, expectedVersion: number, checkpoint: Record<string, unknown>) => {
      if (run.status !== 'waiting_input' || run.checkpointVersion !== expectedVersion) return false;
      Object.assign(run, { status: 'running', checkpointVersion: expectedVersion + 1, closedCheckpoint: checkpoint });
      return true;
    },
  } as unknown as ConversationGenerationRunRepository;
  return { run, service: new SystemOneCheckpointService(new ClosedExecutionCheckpointService(repository)) };
}

describe('System One resumable input checkpoint', () => {
  it('resolves an open free-text argument autonomously without suspending for a human', async () => {
    // The default (non-graph) arg-selection path is fully autonomous: a required free-text arg with
    // no enumerable candidates is derived from the latest user message. It must run the Tool and
    // never emit `closed-input-request` / suspend (only `argumentSource: 'user_input'` may prompt).
    const { run, service } = fixture();
    let effects = 0;
    let captured: unknown;
    const checkpoints: string[] = [];
    const stream = new SystemOneEngineAdapter().run({
      model: 'jev-latest',
      userMessages: ['Read a file'],
      defaultResponses: [],
      resolveTools: async () => ({
        file_read: {
          inputSchema: jsonSchema(schema),
          execute: (args: { path: string }) => {
            effects += 1;
            captured = args;
            return 'content';
          },
        },
      }),
      choice: async (request) => {
        const resultId = Object.keys((request as any).questions.next_action?.criteria ?? {}).find((candidate: string) => candidate.startsWith('result:'));
        return { answers: { next_action: { type: 'choice', choice: resultId ?? 'tool:file_read' } } } as any;
      },
      onInputRequest: (request) => {
        checkpoints.push(request.toolName);
        return service.suspend({ runId: id, ownerId: owner, pending: request });
      },
    });
    const chunks: any[] = [];
    let next = await stream.next();
    while (!next.done) {
      chunks.push(next.value);
      next = await stream.next();
    }
    expect(checkpoints).toEqual([]);
    expect(chunks.some((chunk) => chunk.type === 'closed-input-request')).toBe(false);
    expect(run.status).toBe('running');
    expect(effects).toBe(1);
    expect(captured).toEqual({ path: 'Read a file' });
    expect(chunks.find((chunk) => chunk.type === 'tool-call')).toMatchObject({ toolName: 'file_read', input: { path: 'Read a file' } });
  });

  it('suspends the normal run with observations and completed effect fingerprints', async () => {
    const { run, service } = fixture();
    expect(await service.suspend({ runId: id, ownerId: owner, pending })).toEqual({ version: 1 });
    expect(run.status).toBe('waiting_input');
    expect(run.closedCheckpoint).toMatchObject({
      ownerId: owner,
      requestId: 'request-1',
      observationReferences: ['call-0'],
      completedEffectFingerprints: [JSON.stringify(['ping', {}])],
      systemOne: pending,
    });
  });

  it('rejects wrong owner, stale version and invalid values; claims one valid resume atomically', async () => {
    const { run, service } = fixture();
    await service.suspend({ runId: id, ownerId: owner, pending });
    await expect(
      service.resume({ runId: id, ownerId: 'ab1b36b2-9735-492b-a25e-df6b513df631' as UUID, expectedVersion: 1, values: { path: 'package.json' } }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.resume({ runId: id, ownerId: owner, expectedVersion: 0, values: { path: 'package.json' } })).rejects.toBeInstanceOf(ConflictException);
    await expect(service.resume({ runId: id, ownerId: owner, expectedVersion: 1, values: { path: 42 } })).rejects.toBeInstanceOf(UnprocessableEntityException);
    const resumed = await service.resume({ runId: id, ownerId: owner, expectedVersion: 1, values: { path: 'package.json' } });
    expect(resumed).toMatchObject({
      toolCallId: 'call-1',
      values: { path: 'package.json' },
      observations: pending.observations,
      completedEffectFingerprints: pending.completedEffectFingerprints,
    });
    expect(run.status).toBe('running');
    await expect(service.resume({ runId: id, ownerId: owner, expectedVersion: 1, values: { path: 'package.json' } })).rejects.toBeInstanceOf(ConflictException);
  });

  it('executes the pending Tool once and never replays an earlier completed effect', async () => {
    const { service } = fixture();
    await service.suspend({ runId: id, ownerId: owner, pending });
    const resume = await service.resume({ runId: id, ownerId: owner, expectedVersion: 1, values: { path: 'package.json' } });
    let readCount = 0;
    let pingCount = 0;
    const tools = {
      file_read: {
        inputSchema: jsonSchema(schema),
        execute: () => {
          readCount += 1;
          return 'NestJS 11';
        },
      },
      ping: {
        inputSchema: jsonSchema({ type: 'object', properties: {} }),
        execute: () => {
          pingCount += 1;
          return 'pong';
        },
      },
    };
    const stream = new SystemOneEngineAdapter().run({
      model: 'jev-latest',
      userMessages: ['version?'],
      defaultResponses: [],
      resolveTools: async () => tools,
      resume,
      choice: async () => ({ answers: { next_action: { type: 'choice', choice: 'tool:ping' } } }),
    });
    let next = await stream.next();
    while (!next.done) next = await stream.next();
    expect(readCount).toBe(1);
    expect(pingCount).toBe(0);
    expect(next.value.finishReason).toBe('repeated_effect');
    expect(next.value.providerMetadata?.observations).toMatchObject([
      { toolName: 'ping', ok: true },
      { toolName: 'file_read', ok: true, result: 'NestJS 11' },
    ]);
  });

  it('rechecks a declaration-only Agent Tool before delegation', async () => {
    const events: string[] = [];
    let effects = 0;
    const definition = { inputSchema: jsonSchema({ type: 'object', properties: {} }) };
    let live = true;
    const stream = new SystemOneEngineAdapter().run({
      model: 'jev-latest',
      userMessages: ['Ask advisor'],
      defaultResponses: [],
      resolveTools: async () => {
        const offered = live;
        live = false;
        return offered ? { ask_advisor_backend: definition } : {};
      },
      invokeAgentTool: async () => {
        effects += 1;
        return 'answer';
      },
      onToolLifecycle: (event) => {
        events.push(event.phase);
      },
      choice: async () => ({ answers: { next_action: { type: 'choice', choice: 'tool:ask_advisor_backend' } } }),
      maxSteps: 1,
    });
    let next = await stream.next();
    while (!next.done) next = await stream.next();
    expect(effects).toBe(0);
    expect(events).toEqual(['before', 'error']);
    expect(next.value.providerMetadata?.observations).toMatchObject([{ toolName: 'ask_advisor_backend', ok: false, error: 'TOOL_GRANT_REVOKED' }]);
  });
});
