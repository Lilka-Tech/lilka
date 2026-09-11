import type { CloudManifest, SnapshotArtifact } from './cloud-manifest';
import { assembleCloudSnapshot, createCloudSnapshot } from './cloud-manifest';

export interface SnapshotAgentSource {
  id: string;
  name: string;
  description: string;
  systemPrompt: string;
  modelRequirements?: string[];
  skills?: Array<{ id: string; name: string; description: string; content: string }>;
  tools?: Array<{ id: string; name: string; description: string; parametersSchema: Record<string, unknown> }>;
}
export interface SnapshotAgencySource {
  id: string;
  name: string;
  description: string;
  entryStepId: string;
  steps: Array<{
    id: string;
    name: string;
    prompt: string;
    agent: SnapshotAgentSource;
    allowedNextStepIds: string[];
    stepKind?: 'normal' | 'quality_gate' | 'final' | 'fail';
    qualityGate?: { includes: string };
    maxAttempts?: number;
  }>;
}

export class CloudSnapshotBuilder {
  buildAgent(
    manifest: CloudManifest,
    agent: SnapshotAgentSource,
    provenance: { publisherId: string; sourceVersion: string; createdAt: string },
  ): SnapshotArtifact {
    if (manifest.target.kind !== 'agent' || manifest.target.id !== agent.id) throw new Error('Manifest target does not match agent source');
    return createCloudSnapshot({
      manifest,
      target: {
        kind: 'agent',
        id: agent.id,
        name: agent.name,
        description: agent.description,
        systemPrompt: agent.systemPrompt,
        steps: [{ id: agent.id, prompt: agent.systemPrompt, modelRequirement: agent.modelRequirements?.[0] }],
      },
      dependencies: this.dependencies([agent]),
      provenance,
    });
  }

  buildAgency(
    manifest: CloudManifest,
    agency: SnapshotAgencySource,
    provenance: { publisherId: string; sourceVersion: string; createdAt: string },
  ): SnapshotArtifact {
    if (manifest.target.kind !== 'agency' || manifest.target.id !== agency.id) throw new Error('Manifest target does not match agency source');
    if (agency.steps.some((step) => Object.hasOwn(step, 'order'))) throw new Error('Cloud agency schema v2 rejects legacy step order');
    const steps = [...agency.steps].sort((left, right) => left.id.localeCompare(right.id));
    if (!steps.length) throw new Error('Agency requires at least one step');
    if (!steps.some((step) => step.id === agency.entryStepId)) throw new Error(`Agency entry step not found: ${agency.entryStepId}`);
    const byId = new Map(steps.map((step) => [step.id, step]));
    const reached = new Set<string>();
    const pending = [agency.entryStepId];
    while (pending.length > 0) {
      const id = pending.pop();
      if (!id || reached.has(id)) continue;
      const step = byId.get(id);
      if (!step) throw new Error(`Agency route references missing step: ${id}`);
      reached.add(id);
      for (const targetId of step.allowedNextStepIds) pending.push(targetId);
    }
    const unreachable = steps.filter((step) => !['final', 'fail'].includes(step.stepKind ?? 'normal') && !reached.has(step.id));
    if (unreachable.length > 0) throw new Error(`Agency graph has unreachable steps: ${unreachable.map((step) => step.id).join(', ')}`);
    const agentIds = new Set<string>();
    for (const step of steps) {
      if (agentIds.has(step.id)) throw new Error(`Duplicate agency step: ${step.id}`);
      agentIds.add(step.id);
    }
    return assembleCloudSnapshot({
      manifest,
      target: {
        kind: 'agency',
        id: agency.id,
        name: agency.name,
        description: agency.description,
        systemPrompt: agency.description,
        entryStepId: agency.entryStepId,
        steps: steps.map((step) => ({
          id: step.id,
          prompt: step.prompt,
          modelRequirement: step.agent.modelRequirements?.[0],
          qualityGate: step.qualityGate,
          maxAttempts: step.maxAttempts ?? 1,
          agentId: step.agent.id,
          allowedNextStepIds: [...step.allowedNextStepIds].sort(),
          stepKind: step.stepKind ?? 'normal',
        })),
      },
      dependencies: this.dependencies(steps.map((step) => step.agent)),
      provenance,
    });
  }

  private dependencies(agents: SnapshotAgentSource[]): Record<string, Record<string, unknown>> {
    const dependencies: Record<string, Record<string, unknown>> = {};
    for (const agent of agents) {
      dependencies[`agent:${agent.id}`] = { kind: 'agent', id: agent.id, name: agent.name, systemPrompt: agent.systemPrompt };
      for (const skill of agent.skills ?? []) dependencies[skill.id] = { kind: 'skill', ...skill };
      for (const tool of agent.tools ?? []) dependencies[tool.id] = { kind: 'tool', ...tool };
    }
    return dependencies;
  }
}
