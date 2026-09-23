import type { AgentDefaultResponse } from '@/server/shared/types/agent-default-response';
import type { ChoiceCandidate } from './typesafe-choice.codec';

export type SystemOneAction = { type: 'tool'; toolName: string } | { type: 'default'; responseId: string; text: string } | { type: 'blocked' };

export type SystemOneSnapshot = {
  candidates: ChoiceCandidate[];
  actions: Map<string, SystemOneAction>;
  observations: unknown[];
  truncations: Array<{ index: number; originalChars: number; retainedChars: number }>;
};

type SnapshotInput = {
  tools: Record<string, { description?: string }>;
  defaultResponses: AgentDefaultResponse[];
  observations: unknown[];
  maxObservationChars?: number;
};

/** Projects an already authorized ToolSet into a finite decision catalog. */
export class SystemOneSnapshotAdapter {
  build(input: SnapshotInput): SystemOneSnapshot {
    const candidates: ChoiceCandidate[] = [];
    const actions = new Map<string, SystemOneAction>();
    for (const [toolName, tool] of Object.entries(input.tools).sort(([left], [right]) => left.localeCompare(right))) {
      const id = `tool:${toolName}`;
      if (!/^[A-Za-z0-9_.:-]{1,128}$/.test(id)) continue;
      candidates.push({ id, description: tool.description?.trim().slice(0, 1000) || `Use ${toolName}` });
      actions.set(id, { type: 'tool', toolName });
    }
    for (const response of input.defaultResponses) {
      const id = `default:${response.id}`;
      candidates.push({ id, description: response.label.slice(0, 1000) });
      actions.set(id, { type: 'default', responseId: response.id, text: response.text });
    }
    if (!candidates.length) {
      candidates.push({ id: 'blocked', description: 'No authorized action can make progress' });
      actions.set('blocked', { type: 'blocked' });
    }
    if (candidates.length > 255) throw new Error('System One action catalog exceeds the TypeSafe choice limit');
    const maxChars = Math.max(1, input.maxObservationChars ?? 8000);
    const truncations: SystemOneSnapshot['truncations'] = [];
    const observations = input.observations.map((observation, index) => {
      const serialized = JSON.stringify(observation) ?? String(observation);
      if (serialized.length <= maxChars) return observation;
      truncations.push({ index, originalChars: serialized.length, retainedChars: maxChars });
      return { truncated: true, preview: serialized.slice(0, maxChars) };
    });
    return { candidates, actions, observations, truncations };
  }
}
