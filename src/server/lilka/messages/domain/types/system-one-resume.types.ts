export type SystemOneObservation = { toolCallId: string; toolName: string; ok: boolean; result?: unknown; error?: string };
export type SystemOnePendingInput = {
  requestId: string;
  toolCallId: string;
  toolName: string;
  schema: Record<string, unknown>;
  observations: SystemOneObservation[];
  completedEffectFingerprints: string[];
  graphNodeId?: string;
};
export type SystemOneResumeState = SystemOnePendingInput & { values: Record<string, unknown> };
