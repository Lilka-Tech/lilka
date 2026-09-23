import { ConflictException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import type { UUID } from '@/server/shared/types/uuid';
import type { SystemOnePendingInput, SystemOneResumeState } from '../../outbound/adapters/system-one-engine.adapter';
import type { StartConversationGenerationInput } from '../types/closed-conversation-execution.types';
import { ClosedExecutionCheckpointService } from './closed-execution-checkpoint.service';

/** Stores System One input requests in the normal generation run's atomic checkpoint. */
@Injectable()
export class SystemOneCheckpointService {
  private readonly waiting = new Map<
    UUID,
    { promise: Promise<Record<string, unknown>>; resolve: (values: Record<string, unknown>) => void; reject: (error: Error) => void }
  >();

  constructor(private readonly checkpoints: ClosedExecutionCheckpointService) {}

  async suspend(input: {
    runId: UUID;
    ownerId: UUID;
    pending: SystemOnePendingInput;
    startInput?: StartConversationGenerationInput;
  }): Promise<{ version: number }> {
    const { pending } = input;
    const data = {
      runId: input.runId,
      ownerId: input.ownerId,
      requestId: pending.requestId,
      schema: pending.schema,
      pendingProposalId: pending.toolCallId,
      observationReferences: pending.observations.map((observation) => observation.toolCallId),
      completedEffectFingerprints: pending.completedEffectFingerprints,
      systemOne: pending,
      startInput: input.startInput,
    };
    const checkpoint = await this.checkpoints.suspend(data);
    let resolve!: (values: Record<string, unknown>) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<Record<string, unknown>>((done, fail) => {
      resolve = done;
      reject = fail;
    });
    this.waiting.set(input.runId, { promise, resolve, reject });
    return { version: checkpoint.version };
  }

  waitForResume(runId: UUID, signal?: AbortSignal): Promise<Record<string, unknown>> {
    const pending = this.waiting.get(runId);
    if (!pending) throw new ConflictException('System One run is not waiting for input');
    if (signal?.aborted) return Promise.reject(new Error('System One run cancelled'));
    if (!signal) return pending.promise;
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        this.waiting.delete(runId);
        reject(new Error('System One run cancelled'));
      };
      signal.addEventListener('abort', onAbort, { once: true });
      pending.promise.then(
        (values) => {
          signal.removeEventListener('abort', onAbort);
          resolve(values);
        },
        (error) => {
          signal.removeEventListener('abort', onAbort);
          reject(error);
        },
      );
    });
  }

  async resume(input: { runId: UUID; ownerId: UUID; expectedVersion: number; values: Record<string, unknown> }): Promise<SystemOneResumeState> {
    const waiter = this.waiting.get(input.runId);
    if (!waiter && !(await this.checkpoints.find(input.runId, input.ownerId))?.startInput) {
      throw new ConflictException('System One run cannot resume without its original input');
    }
    const checkpoint = await this.checkpoints.resume(input);
    const pending = (checkpoint as typeof checkpoint & { systemOne?: SystemOnePendingInput }).systemOne;
    if (!pending || pending.requestId !== checkpoint.requestId) throw new UnprocessableEntityException('System One checkpoint is invalid');
    const values = checkpoint.values ?? {};
    this.waiting.delete(input.runId);
    waiter?.resolve(values);
    return { ...pending, values };
  }
}
