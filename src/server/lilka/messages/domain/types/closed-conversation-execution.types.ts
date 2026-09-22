import type {
  ClosedExecutionInput,
  ClosedExecutionResult,
} from "@/server/lilka/messages/domain/services/resumable-agent-executor.service";
import type { UUID } from "@/server/shared/types/uuid";
import type { GenerateConversationStreamUseCase } from "../use-cases/generate-conversation-stream.use-case";

export type StartConversationGenerationInput = Parameters<
  GenerateConversationStreamUseCase["execute"]
>[0];

export type ClosedExecutionCheckpoint = {
  runId: UUID;
  ownerId: UUID;
  requestId: string;
  version: number;
  schema: Record<string, unknown>;
  pendingProposalId: string;
  observationReferences: string[];
  completedEffectFingerprints: string[];
  observations?: ClosedExecutionResult["observations"];
  trace?: ClosedExecutionResult["trace"];
  steps?: number;
  effects?: number;
  values?: Record<string, unknown>;
  startInput?: StartConversationGenerationInput;
};

export type SuspendClosedExecutionInput = Omit<
  ClosedExecutionCheckpoint,
  "version" | "values"
>;

export type ClosedConversationExecutionSession = {
  ownerId: UUID;
  startInput?: StartConversationGenerationInput;
  persistResult?(result: ClosedExecutionResult): Promise<void>;
  execution: ClosedExecutionInput;
  resume(
    values: Record<string, unknown>,
    checkpoint: ClosedExecutionCheckpoint,
  ): ClosedExecutionInput;
};
