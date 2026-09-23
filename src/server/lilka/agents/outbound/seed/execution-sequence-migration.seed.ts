import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import type { ExecutionBackendEntry } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentEntity } from '../../domain/entities/agent.entity';

export const AGENT_RUNTIME_CONFIGURATION_MIGRATION_ID = '202609220001-agent-runtime-to-engine-harness-hooks';

export type AgentRuntimeMigrationDiagnostic = { source: string; code: string; reference?: string };
export type AgentRuntimeMigrationPlan = {
  before: { executionSequence: ExecutionBackendEntry[]; legacyFields: string[] };
  after: { executionSequence: ExecutionBackendEntry[]; harness: Record<string, unknown>; hookSources: string[] };
  diagnostics: AgentRuntimeMigrationDiagnostic[];
  changed: boolean;
};

type LegacyAgentRuntimeMigrationInput = Pick<
  AgentEntity,
  | 'executionSequence'
  | 'model'
  | 'fallbackModelIds'
  | 'acpProvider'
  | 'fallbackAcpProviderIds'
  | 'acpCommand'
  | 'type'
  | 'toolUseMode'
  | 'skillUseMode'
  | 'mcpUseMode'
  | 'toolExecutionMode'
> & {
  cognitivePolicy?: {
    routes: { loop?: { engines: Array<{ kind: 'decision' | 'model' | 'acp'; id: UUID }> } };
  } | null;
  executionStrategy?: string | null;
  decisionModelId?: UUID | null;
  runtimeProfile?: string | null;
  runtimeBehaviorOverrides?: Record<string, unknown> | null;
};

/**
 * One-time boot migration that populates the `executionSequence` field from the
 * legacy separate fields (`model`, `fallbackModelIds`, `acpProvider`,
 * `fallbackAcpProviderIds`).
 *
 * Idempotent: only touches agents whose `executionSequence` is empty (`[]`) AND
 * that have at least one legacy backend configured.
 */
@Injectable()
export class ExecutionSequenceMigrationSeed {
  constructor(
    @InjectPinoLogger(ExecutionSequenceMigrationSeed.name)
    private readonly logger: PinoLogger,
    private readonly dataSource: DataSource,
  ) {}

  async runPostListenBootstrap() {
    const repository = this.dataSource.getRepository(AgentEntity);
    const agents = await repository.find({
      relations: ['model', 'acpProvider'],
    });

    const modelIds = new Set<string>((await this.dataSource.query('SELECT id FROM model_entity')).map((row: { id: string }) => row.id));
    const acpIds = new Set<string>((await this.dataSource.query('SELECT id FROM acp_provider_entity')).map((row: { id: string }) => row.id));
    let migratedCount = 0;
    const reports: Array<{ agentId: string; plan: AgentRuntimeMigrationPlan }> = [];

    for (const agent of agents) {
      const plan = planAgentRuntimeMigration(agent as LegacyAgentRuntimeMigrationInput, { modelIds, acpIds });
      reports.push({ agentId: agent.id, plan });
      if (plan.changed)
        if (
          (
            await repository
              .createQueryBuilder()
              .update(AgentEntity)
              .set({ executionSequence: plan.after.executionSequence })
              .where('id = :id AND executionSequence = :empty', { id: agent.id, empty: '[]' })
              .execute()
          ).affected === 1
        )
          migratedCount++;
    }

    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    await this.dataSource.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
      AGENT_RUNTIME_CONFIGURATION_MIGRATION_ID,
      JSON.stringify({ version: 1, reports }),
    ]);

    if (migratedCount > 0) {
      this.logger.info(`Migrated executionSequence for ${migratedCount} agent(s) from legacy fields`);
    }
  }

  private buildSequenceFromLegacyFields(agent: AgentEntity): ExecutionBackendEntry[] {
    return buildExecutionSequenceFromLegacy(agent);
  }
}

export function planAgentRuntimeMigration(
  agent: LegacyAgentRuntimeMigrationInput,
  available: { modelIds: ReadonlySet<string>; acpIds: ReadonlySet<string> },
): AgentRuntimeMigrationPlan {
  const current = agent.executionSequence ?? [];
  const diagnostics: AgentRuntimeMigrationDiagnostic[] = [];
  const legacyFields = [
    agent.executionStrategy && 'executionStrategy',
    agent.decisionModelId && 'decisionModelId',
    agent.cognitivePolicy && 'cognitivePolicy',
    agent.runtimeProfile && agent.runtimeProfile !== 'inherit' && 'runtimeProfile',
    agent.runtimeBehaviorOverrides && Object.keys(agent.runtimeBehaviorOverrides).length && 'runtimeBehaviorOverrides',
  ].filter((value): value is string => Boolean(value));
  const policyEngines = agent.cognitivePolicy?.routes.loop?.engines ?? [];
  if (agent.cognitivePolicy && policyEngines.length === 0) diagnostics.push({ source: 'cognitivePolicy.routes.loop', code: 'route_disabled' });
  const proposed = current.length
    ? current
    : agent.cognitivePolicy
      ? policyEngines.flatMap((engine) => {
          if (engine.kind === 'decision') {
            diagnostics.push({ source: 'cognitivePolicy.routes.loop', code: 'decision_engine_requires_hook_action', reference: engine.id });
            return [];
          }
          return [{ type: engine.kind, id: engine.id } as ExecutionBackendEntry];
        })
      : buildExecutionSequenceFromLegacy(agent);
  const sequence = proposed.filter((entry) => {
    const exists = entry.type === 'model' ? available.modelIds.has(entry.id) : available.acpIds.has(entry.id);
    if (!exists) diagnostics.push({ source: 'executionSequence', code: 'engine_reference_unresolved', reference: `${entry.type}:${entry.id}` });
    return exists;
  });
  if (current.length) diagnostics.push({ source: 'executionSequence', code: 'edited_target_preserved' });
  if (agent.decisionModelId) diagnostics.push({ source: 'decisionModelId', code: 'decision_engine_requires_hook_action', reference: agent.decisionModelId });
  const hookSources = [
    ...(agent.runtimeProfile && agent.runtimeProfile !== 'inherit' ? [`runtimeProfile:${agent.runtimeProfile}`] : []),
    ...Object.keys(agent.runtimeBehaviorOverrides ?? {})
      .sort()
      .map((key) => `runtimeBehaviorOverrides:${key}`),
  ];
  return {
    before: { executionSequence: current, legacyFields },
    after: {
      executionSequence: current.length ? current : sequence,
      harness: {
        toolUseMode: agent.toolUseMode,
        skillUseMode: agent.skillUseMode,
        mcpUseMode: agent.mcpUseMode,
        toolExecutionMode: agent.toolExecutionMode,
      },
      hookSources,
    },
    diagnostics,
    changed: current.length === 0 && sequence.length > 0,
  };
}

/**
 * Builds an `executionSequence` array from the legacy separate fields.
 * Exported for use in tests and other migration utilities.
 */
export function buildExecutionSequenceFromLegacy(agent: {
  model?: { id: string } | null;
  fallbackModelIds?: string[];
  acpProvider?: { id: string } | null;
  fallbackAcpProviderIds?: string[];
  acpCommand?: string | null;
  type?: string;
}): ExecutionBackendEntry[] {
  const sequence: ExecutionBackendEntry[] = [];

  const hasAcpProvider = Boolean(agent.acpProvider?.id);
  const hasModel = Boolean(agent.model?.id);
  const isAcpType = agent.type === AgentType.ACP || Boolean(agent.acpCommand);

  if (isAcpType || hasAcpProvider) {
    // ACP backends first
    if (agent.acpProvider?.id) {
      sequence.push({ type: 'acp', id: agent.acpProvider.id as UUID });
    }
    for (const id of agent.fallbackAcpProviderIds ?? []) {
      if (id && !sequence.some((e) => e.type === 'acp' && e.id === id)) {
        sequence.push({ type: 'acp', id: id as UUID });
      }
    }
    // If agent also has model (shouldn't happen with old normalization, but defensive)
    if (hasModel && agent.model?.id) {
      sequence.push({ type: 'model', id: agent.model.id as UUID });
    }
    for (const id of agent.fallbackModelIds ?? []) {
      if (id && !sequence.some((e) => e.type === 'model' && e.id === id)) {
        sequence.push({ type: 'model', id: id as UUID });
      }
    }
  } else if (hasModel) {
    // Model backends
    sequence.push({ type: 'model', id: agent.model?.id as UUID });
    for (const id of agent.fallbackModelIds ?? []) {
      if (id && !sequence.some((e) => e.type === 'model' && e.id === id)) {
        sequence.push({ type: 'model', id: id as UUID });
      }
    }
    // If agent has ACP fallbacks too (defensive)
    if (agent.acpProvider?.id) {
      sequence.push({ type: 'acp', id: agent.acpProvider.id as UUID });
    }
    for (const id of agent.fallbackAcpProviderIds ?? []) {
      if (id && !sequence.some((e) => e.type === 'acp' && e.id === id)) {
        sequence.push({ type: 'acp', id: id as UUID });
      }
    }
  }

  return sequence;
}
