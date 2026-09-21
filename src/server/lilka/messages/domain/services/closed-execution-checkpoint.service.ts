import { ConflictException, ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import Ajv from 'ajv';
import type { ClosedExecutionResult } from '@/server/lilka/cognitive-runtime/application/services/closed-agent-executor.service';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationGenerationRunRepository } from '../repositories/conversation-generation-run.repository';
import type { StartConversationGenerationInput } from './conversation-generation-run.service';

export type ClosedExecutionCheckpoint = {
  runId: UUID;
  ownerId: UUID;
  requestId: string;
  version: number;
  schema: Record<string, unknown>;
  pendingProposalId: string;
  observationReferences: string[];
  completedEffectFingerprints: string[];
  observations?: ClosedExecutionResult['observations'];
  trace?: ClosedExecutionResult['trace'];
  steps?: number;
  effects?: number;
  values?: Record<string, unknown>;
  startInput?: StartConversationGenerationInput;
};

export type SuspendClosedExecutionInput = Omit<ClosedExecutionCheckpoint, 'version' | 'values'>;

@Injectable()
export class ClosedExecutionCheckpointService {
  private readonly ajv = new Ajv({ allErrors: true, strict: false, validateFormats: false });

  constructor(private readonly runs: ConversationGenerationRunRepository) {}

  async suspend(input: SuspendClosedExecutionInput): Promise<ClosedExecutionCheckpoint> {
    const run = await this.runs.findById(input.runId);
    if (!run) throw new NotFoundException(`Conversation generation run not found: ${input.runId}`);
    const checkpoint: ClosedExecutionCheckpoint = { ...input, version: (run.checkpointVersion ?? 0) + 1 };
    await this.runs.update(input.runId, {
      status: 'waiting_input',
      checkpointVersion: checkpoint.version,
      waitingRequestId: input.requestId,
      checkpointId: input.requestId,
      closedCheckpoint: checkpoint,
    });
    return checkpoint;
  }

  async find(runId: UUID, ownerId: UUID): Promise<ClosedExecutionCheckpoint | null> {
    const run = await this.runs.findById(runId);
    const checkpoint = run?.closedCheckpoint as ClosedExecutionCheckpoint | null | undefined;
    if (!checkpoint) return null;
    if (checkpoint.ownerId !== ownerId) throw new ForbiddenException('Checkpoint owner does not match the current principal');
    return checkpoint;
  }

  async resume(input: { runId: UUID; ownerId: UUID; expectedVersion: number; values: Record<string, unknown> }): Promise<ClosedExecutionCheckpoint> {
    const checkpoint = await this.find(input.runId, input.ownerId);
    if (!checkpoint) throw new NotFoundException(`Closed execution checkpoint not found: ${input.runId}`);
    if (checkpoint.version !== input.expectedVersion) throw new ConflictException('Checkpoint version is stale');
    const validate = this.ajv.compile(checkpoint.schema);
    if (!validate(input.values)) throw new UnprocessableEntityException(`Checkpoint input does not match schema: ${this.ajv.errorsText(validate.errors)}`);
    const resumed = { ...checkpoint, version: checkpoint.version + 1, values: structuredClone(input.values) };
    await this.claim(resumed, input.expectedVersion);
    return resumed;
  }

  async claim(checkpoint: ClosedExecutionCheckpoint, expectedVersion: number): Promise<void> {
    const claimed = await this.runs.claimClosedCheckpoint(checkpoint.runId, expectedVersion, checkpoint);
    if (!claimed) throw new ConflictException('Checkpoint version is stale or the run is no longer waiting for input');
  }

  async resumeForRun(input: { runId: UUID; expectedVersion: number; values: Record<string, unknown> }): Promise<ClosedExecutionCheckpoint> {
    const run = await this.runs.findById(input.runId);
    const checkpoint = run?.closedCheckpoint as ClosedExecutionCheckpoint | null | undefined;
    if (!checkpoint) throw new NotFoundException(`Closed execution checkpoint not found: ${input.runId}`);
    if (run?.status !== 'waiting_input') throw new ConflictException('Closed execution run is not waiting for input');
    return this.validateResume({ ...input, ownerId: checkpoint.ownerId }, checkpoint);
  }

  private async validateResume(
    input: { runId: UUID; ownerId: UUID; expectedVersion: number; values: Record<string, unknown> },
    checkpoint: ClosedExecutionCheckpoint,
  ): Promise<ClosedExecutionCheckpoint> {
    if (checkpoint.ownerId !== input.ownerId) throw new ForbiddenException('Checkpoint owner does not match the current principal');
    if (checkpoint.version !== input.expectedVersion) throw new ConflictException('Checkpoint version is stale');
    const validate = this.ajv.compile(checkpoint.schema);
    if (!validate(input.values)) throw new UnprocessableEntityException(`Checkpoint input does not match schema: ${this.ajv.errorsText(validate.errors)}`);
    return { ...checkpoint, version: checkpoint.version + 1, values: structuredClone(input.values) };
  }
}
