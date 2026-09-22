import { createHash } from 'node:crypto';
import type { ToolParametersSchema } from '@/server/shared/types/tool-parameters-schema';
import type { RuntimeStateSnapshot } from '../types/decision.types';

export type CapabilityRef = {
  kind: 'tool' | 'mcp' | 'filesystem' | 'knowledge' | 'memory' | 'agent' | 'workflow';
  id: string;
  transport?: string;
};

export type CapabilityProposal = {
  id: string;
  capability: CapabilityRef;
  operation: string;
  description: string;
  inputSchemaHash: string;
  resolvedArguments: Record<string, never>;
  unresolvedSlots: [];
  effect: 'read' | 'write' | 'delegate' | 'transition';
  requiresConfirmation: boolean;
  provenance: {
    stateVersion: string;
    catalogKey: string;
    schemaVersion: string;
    origin: string;
  };
};

export type CapabilityProposalSet = {
  stateVersion: string;
  capabilitySetHash: string;
  proposals: CapabilityProposal[];
  diagnostics: Array<{ capabilityId: string; code: string; message: string }>;
  reduction: { strategy: 'stable_id'; total: number; included: number; omitted: number; limit: number };
};

type CapabilityCatalogItem = {
  key: string;
  name: string;
  description: string;
  parametersSchema?: ToolParametersSchema;
  origin: string;
  effective: boolean;
  reasonCode: string;
  reason: string;
  protocolEffect?: 'native-tool' | 'fs' | 'terminal' | 'mcp' | 'ignored';
};

type CatalogReader = {
  query(input: { agentId: string; projectId?: string }): Promise<CapabilityCatalogItem[]>;
};

const EMPTY_SCHEMA: ToolParametersSchema = { type: 'object', properties: {} };

export class CapabilityProposalBuilderService {
  constructor(private readonly catalog: CatalogReader) {}

  async build(snapshot: RuntimeStateSnapshot, options: { limit?: number } = {}): Promise<CapabilityProposalSet> {
    if (!snapshot.agentId) throw new Error('Capability proposals require an agentId');
    const catalog = await this.catalog.query({ agentId: snapshot.agentId, projectId: snapshot.projectId });
    const diagnostics = catalog
      .filter((item) => !item.effective)
      .map((item) => ({ capabilityId: item.key, code: item.reasonCode, message: item.reason }))
      .sort((a, b) => a.capabilityId.localeCompare(b.capabilityId));
    const catalogProposals = catalog.filter((item) => item.effective).map((item) => this.fromCatalog(item, snapshot.stateVersion));
    const stateProposals = [
      ...(snapshot.availableAgents ?? []).map((agent) =>
        this.proposal(
          snapshot.stateVersion,
          `agent:${agent.agentId}`,
          'agent',
          agent.name,
          agent.description ?? agent.name,
          'delegate',
          EMPTY_SCHEMA,
          'runtime-state',
        ),
      ),
      ...(snapshot.memoryCandidates ?? [])
        .filter((memory) => memory.authorized)
        .map((memory) =>
          this.proposal(
            snapshot.stateVersion,
            `memory:${memory.scope}`,
            'memory',
            String(memory.scope),
            `Authorized ${memory.scope} memory`,
            'read',
            EMPTY_SCHEMA,
            'runtime-state',
          ),
        ),
      ...(snapshot.knowledgeCandidates ?? []).map((knowledge) =>
        this.proposal(
          snapshot.stateVersion,
          `knowledge:${knowledge.chunkId}`,
          'knowledge',
          'retrieve',
          knowledge.sourceTitle ?? knowledge.summary ?? String(knowledge.chunkId),
          'read',
          EMPTY_SCHEMA,
          'runtime-state',
        ),
      ),
      ...(snapshot.workflowTransitions ?? []).map((transition) =>
        this.proposal(
          snapshot.stateVersion,
          `workflow:${transition.kind}:${transition.targetStepId ?? ''}`,
          'workflow',
          transition.kind,
          transition.label,
          'transition',
          EMPTY_SCHEMA,
          'runtime-state',
        ),
      ),
    ];
    const all = [...catalogProposals, ...stateProposals].sort(
      (a, b) => a.capability.kind.localeCompare(b.capability.kind) || a.capability.id.localeCompare(b.capability.id),
    );
    const requestedLimit = options.limit ?? all.length;
    const limit = Math.max(0, Math.floor(requestedLimit));
    const proposals = all.slice(0, limit);
    const hashInput = {
      proposals: all.map((proposal) => ({ id: proposal.capability.id, schema: proposal.inputSchemaHash })),
      diagnostics: diagnostics.map(({ capabilityId, code }) => ({ capabilityId, code })),
    };

    return {
      stateVersion: snapshot.stateVersion,
      capabilitySetHash: hash(hashInput),
      proposals,
      diagnostics,
      reduction: { strategy: 'stable_id', total: all.length, included: proposals.length, omitted: all.length - proposals.length, limit },
    };
  }

  private fromCatalog(item: CapabilityCatalogItem, stateVersion: string): CapabilityProposal {
    const kind = capabilityKind(item);
    const effect = /(?:write|create|update|delete|remove|send|execute|run)/i.test(item.name) ? 'write' : kind === 'agent' ? 'delegate' : 'read';
    return this.proposal(
      stateVersion,
      item.key,
      kind,
      item.name,
      item.description,
      effect,
      item.parametersSchema ?? EMPTY_SCHEMA,
      item.origin,
      item.protocolEffect,
    );
  }

  private proposal(
    stateVersion: string,
    id: string,
    kind: CapabilityRef['kind'],
    operation: string,
    description: string,
    effect: CapabilityProposal['effect'],
    schema: ToolParametersSchema,
    origin: string,
    transport?: string,
  ): CapabilityProposal {
    return {
      id: `proposal:${id}`,
      capability: { kind, id, ...(transport ? { transport } : {}) },
      operation,
      description,
      inputSchemaHash: hash(schema),
      resolvedArguments: {},
      unresolvedSlots: [],
      effect,
      requiresConfirmation: effect === 'write',
      provenance: { stateVersion, catalogKey: id, schemaVersion: hash(schema), origin },
    };
  }
}

const DECLARED_CAPABILITY_KINDS: CapabilityRef['kind'][] = ['tool', 'filesystem', 'knowledge', 'memory', 'agent', 'workflow'];

function capabilityKind(item: CapabilityCatalogItem): CapabilityRef['kind'] {
  if (item.protocolEffect === 'mcp' || item.origin === 'mcp') return 'mcp';
  const declared = item.parametersSchema?.['x-capability-kind'];
  if (typeof declared === 'string' && DECLARED_CAPABILITY_KINDS.includes(declared as CapabilityRef['kind'])) return declared as CapabilityRef['kind'];
  if (item.protocolEffect === 'fs') return 'filesystem';
  return ORIGIN_CAPABILITY_KIND[item.origin] ?? 'tool';
}

const ORIGIN_CAPABILITY_KIND: Partial<Record<string, CapabilityRef['kind']>> = {
  advisor: 'agent',
  'subagent-runtime': 'agent',
  'agency-runtime': 'workflow',
};

function hash(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex').slice(0, 16);
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item,
  );
}
