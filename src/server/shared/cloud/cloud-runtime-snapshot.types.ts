export interface CloudRuntimeStep {
  id: string;
  prompt: string;
  agentRef?: string;
  agentSystemPrompt?: string;
  allowedToolRefs?: string[];
  modelRequirement?: string;
  tool?: { name: string; input: unknown };
  qualityGate?: { includes: string };
  maxAttempts?: number;
  numberOfReexecutions?: number;
  allowedNextStepIds?: string[];
  stepKind?: 'normal' | 'quality_gate' | 'final' | 'fail';
}

export interface CloudRuntimeSnapshot {
  kind: 'agent' | 'agency';
  systemPrompt: string;
  entryStepId?: string;
  steps: CloudRuntimeStep[];
}
