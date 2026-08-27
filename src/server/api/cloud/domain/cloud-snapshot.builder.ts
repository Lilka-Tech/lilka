import type { CloudManifest, SnapshotArtifact } from './cloud-manifest';
import { createCloudSnapshot } from './cloud-manifest';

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
  steps: Array<{
    id: string;
    order: number;
    name: string;
    prompt: string;
    agent: SnapshotAgentSource;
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
    const ordered = [...agency.steps].sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));
    if (!ordered.length) throw new Error('Agency requires at least one step');
    const agentIds = new Set<string>();
    for (const step of ordered) {
      if (agentIds.has(step.id)) throw new Error(`Duplicate agency step: ${step.id}`);
      agentIds.add(step.id);
    }
    return createCloudSnapshot({
      manifest,
      target: {
        kind: 'agency',
        id: agency.id,
        name: agency.name,
        description: agency.description,
        systemPrompt: agency.description,
        steps: ordered.map((step) => ({
          id: step.id,
          prompt: step.prompt,
          modelRequirement: step.agent.modelRequirements?.[0],
          qualityGate: step.qualityGate,
          maxAttempts: step.maxAttempts ?? 1,
          agentId: step.agent.id,
        })),
      },
      dependencies: this.dependencies(ordered.map((step) => step.agent)),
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
