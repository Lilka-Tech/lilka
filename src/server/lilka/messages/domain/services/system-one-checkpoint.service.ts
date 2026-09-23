import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import type { UUID } from '@/server/shared/types/uuid';
import type { SystemOnePendingInput, SystemOneResumeState } from '../../outbound/adapters/system-one-engine.adapter';
import { ClosedExecutionCheckpointService } from './closed-execution-checkpoint.service';

/** Stores System One input requests in the normal generation run's atomic checkpoint. */
@Injectable()
export class SystemOneCheckpointService {
  constructor(private readonly checkpoints: ClosedExecutionCheckpointService) {}

  async suspend(input: { runId: UUID; ownerId: UUID; pending: SystemOnePendingInput }): Promise<{ version: number }> {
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
    };
    const checkpoint = await this.checkpoints.suspend(data);
    return { version: checkpoint.version };
  }

  async resume(input: { runId: UUID; ownerId: UUID; expectedVersion: number; values: Record<string, unknown> }): Promise<SystemOneResumeState> {
    const checkpoint = await this.checkpoints.resume(input);
    const pending = (checkpoint as typeof checkpoint & { systemOne?: SystemOnePendingInput }).systemOne;
    if (!pending || pending.requestId !== checkpoint.requestId) throw new UnprocessableEntityException('System One checkpoint is invalid');
    return { ...pending, values: checkpoint.values ?? {} };
  }
}
