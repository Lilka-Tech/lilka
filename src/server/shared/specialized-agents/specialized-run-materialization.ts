import type { MessageStreamChunk, StoredStreamPart } from '@/server/shared/types/message-generation.type';
import { AgentIoProfileSchema } from './agent-io-profile.schema';
import { materializeSpecializedAssistantOutput, materializeSpecializedRunOutput } from './materialize-agent-output';
import type { ToolResultCandidate } from './response-mapping';
import { digestToolInput } from './response-mapping';

export function collectToolResultCandidatesFromStreamParts(parts: readonly (MessageStreamChunk | StoredStreamPart)[], runId: string): ToolResultCandidate[] {
  const candidates: ToolResultCandidate[] = [];
  for (const part of parts) {
    if (part.type !== 'tool-result') continue;
    const toolCallId = part.toolCallId;
    const toolName = part.toolName;
    if (typeof toolCallId !== 'string' || !toolCallId || typeof toolName !== 'string' || !toolName) continue;
    candidates.push({
      toolRef: toolName,
      callId: toolCallId,
      runId,
      status: 'success',
      output: part.output,
    });
  }
  return candidates;
}

/** Applies ioProfile materialization to a finished generation before persistence (main runs only). */
export function applySpecializedMaterializationToGeneration(input: {
  ioProfile: unknown;
  lifecycleTrigger?: string;
  generationRunId: string;
  userPrompt: string;
  generation: { text: string; streamParts: (MessageStreamChunk | StoredStreamPart)[] };
}): void {
  if (input.lifecycleTrigger === 'child') return;
  const parsed = AgentIoProfileSchema.safeParse(input.ioProfile);
  if (!parsed.success || !parsed.data.response) return;

  const toolResults = collectToolResultCandidatesFromStreamParts(input.generation.streamParts, input.generationRunId);
  const materialized = materializeSpecializedRunOutput(parsed.data, {
    assistantText: input.generation.text,
    runId: input.generationRunId,
    inputDigest: digestToolInput(input.userPrompt),
    toolResults,
  });
  if (materialized === input.generation.text) return;
  input.generation.text = materialized;
  const lastTextIndex = [...input.generation.streamParts].reverse().findIndex((part) => part.type === 'text-delta');
  if (lastTextIndex >= 0) {
    const index = input.generation.streamParts.length - 1 - lastTextIndex;
    const part = input.generation.streamParts[index];
    if (part?.type === 'text-delta') {
      input.generation.streamParts[index] = { ...part, text: materialized };
    }
  }
}

export { materializeSpecializedAssistantOutput, materializeSpecializedRunOutput };
