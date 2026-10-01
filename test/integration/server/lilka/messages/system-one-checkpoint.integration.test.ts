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
  it('does not infer a filesystem path or suspend for generated input in System 1', async () => {
    let effects = 0;
    let checkpoints = 0;
    const stream = new SystemOneEngineAdapter().run({
      model: 'jev-latest',
      userMessages: ['Read a file'],
      defaultResponses: [],
      resolveTools: async () => ({
        file_read: {
          inputSchema: jsonSchema(schema),
          execute: () => {
            effects++;
            return 'content';
          },
        },
      }),
      choice: async () => ({ answers: { next_action: { type: 'choice', choice: 'blocked' } } }),
      onInputRequest: async () => {
        checkpoints++;
        return { version: 1 };
      },
    });
    for await (const _chunk of stream) {
    }
    expect(effects).toBe(0);
    expect(checkpoints).toBe(0);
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

  it('restores observations but does not execute an old pending call outside a fresh surface', async () => {
    const { service } = fixture();
    await service.suspend({ runId: id, ownerId: owner, pending });
    const resume = await service.resume({ runId: id, ownerId: owner, expectedVersion: 1, values: { path: 'package.json' } });
    let effects = 0;
    const stream = new SystemOneEngineAdapter().run({
      model: 'jev-latest',
      userMessages: ['version?'],
      defaultResponses: [],
      resolveTools: async () => ({ file_read: { inputSchema: jsonSchema(schema), execute: () => effects++ } }),
      resume,
      choice: async () => ({ answers: { next_action: { type: 'choice', choice: 'result:call-0' } } }),
    });
    let next = await stream.next();
    while (!next.done) next = await stream.next();
    expect(effects).toBe(0);
    expect(next.value.text).toBe('pong');
    expect(next.value.providerMetadata?.observations).toEqual(pending.observations);
  });

  it('rechecks a declaration-only Agent Tool before delegation', async () => {
    let effects = 0;
    let removed = false;
    let choices = 0;
    const stream = new SystemOneEngineAdapter().run({
      model: 'jev-latest',
      userMessages: ['Ask advisor'],
      defaultResponses: [],
      actionSurfaceConfig: { enabledProviders: ['tools'] },
      resolveTools: async () => (removed ? {} : { ask_advisor_backend: { inputSchema: jsonSchema({ type: 'object', properties: {} }) } }),
      invokeAgentTool: async () => {
        effects++;
        return 'answer';
      },
      choice: async () => {
        choices++;
        if (choices === 2) removed = true;
        return {
          answers: {
            next_action: { type: 'choice', choice: choices === 1 ? 'tools:search' : choices === 2 ? 'tools:execute:ask_advisor_backend' : 'blocked' },
          },
        };
      },
    });
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    expect(effects).toBe(0);
    expect(chunks.some((chunk) => chunk.type === 'tool-error')).toBe(true);
  });
});
