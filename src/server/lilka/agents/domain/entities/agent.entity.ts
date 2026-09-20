import { Entity, ManyToOne, OneToMany, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { z } from 'zod';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { DecisionModelEntity } from '@/server/lilka/cognitive-runtime/domain/entities/decision-model.entity';
import { type CognitivePolicy, CognitivePolicySchema } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import { DecisionPolicySchema } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { AgentKnowledgeLabBindingEntity } from '@/server/lilka/knowledge-labs/domain/entities/agent-knowledge-lab-binding.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import {
  type AgentRuntimeBehaviorOverrides,
  AgentRuntimeBehaviorOverridesSchema,
  type AgentRuntimeProfileId,
  AgentRuntimeProfileIdSchema,
} from '@/server/shared/types/agent-runtime-behavior';
import { type ExecutionBackendEntry, ExecutionSequenceSchema, type ResolvedExecutionEntry } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';
import { ZodColumn, ZodProperty } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableJsonObjectSchema, NullableStringSchema, NullableUuidSchema } from '@/server/shared/zod/zod.schema';

@Entity()
export class AgentEntity {
  /** Non-persisted summary returned by explicit cross-project copy operations. */
  copyReport?: {
    copiedPermissionCount: number;
    omittedProjectPermissionCount: number;
    resetFields: string[];
    omittedRelations: string[];
    remappedPermissions?: Array<{ kind: string; sourceId: UUID; targetId: UUID }>;
    skillDependencies?: {
      cloned: Array<{ sourceId: UUID; targetId: UUID; name: string }>;
      reused: Array<{ sourceId: UUID; targetId: UUID; name: string }>;
      omitted: Array<{ sourceId: UUID; name: string }>;
    };
  };
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'varchar', default: AgentType.INTERNAL }, z.enum(AgentType).default(AgentType.INTERNAL))
  type!: AgentType;

  /**
   * Rename-proof marker binding this agent to a system behavior (e.g. `context-compression`,
   * `memory-extraction`). When set, the agent is owned by the Behaviors hub: it is hidden from
   * Workshop and blocked from ordinary edit/delete. Null for user-owned agents.
   */
  @ZodColumn({ type: 'varchar', nullable: true }, NullableStringSchema)
  behaviorKey?: string | null;

  @ZodColumn({}, z.string().min(1))
  name!: string;

  @ZodColumn({ type: 'text', default: '' }, z.string().max(20_000).optional().default(''))
  description!: string;

  @ZodColumn({ type: 'text', nullable: true }, z.string().nullable().optional())
  systemPrompt?: string | null;

  @ZodColumn({ nullable: true }, NullableStringSchema)
  acpCommand?: string | null;

  @ZodColumn({ nullable: true }, NullableStringSchema)
  acpArgs?: string | null;

  @ZodColumn({ nullable: true }, NullableStringSchema)
  acpEnv?: string | null;

  /**
   * Dynamic options for the agent's ACP execution backend (e.g. the ACP's own model/mode
   * selectors), keyed by the option id discovered via the ACP `initialize`/`session/new`
   * handshake. This is separate from — and never overlaps with — `model`/`fallbackModelIds`,
   * which are always the Lilka model selector and never apply to ACP agents.
   */
  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  acpOptions?: Record<string, unknown> | null;

  /**
   * Unified ordered queue of execution backends. Each entry is either an ACP provider
   * or an LLM model. The system tries them in order; on retryable failure it falls
   * through to the next entry. Replaces the old `model`/`fallbackModelIds`/`acpProvider`/
   * `fallbackAcpProviderIds` fields which are kept temporarily for retrocompatibility.
   */
  @ZodColumn({ type: 'simple-json', default: '[]' }, ExecutionSequenceSchema)
  executionSequence!: ExecutionBackendEntry[];

  @ZodColumn({ type: 'varchar', default: AgentCapabilityMode.DIRECT }, z.enum(AgentCapabilityMode).default(AgentCapabilityMode.DIRECT))
  toolUseMode!: AgentCapabilityMode;

  @ZodColumn({ type: 'varchar', default: AgentCapabilityMode.DIRECT }, z.enum(AgentCapabilityMode).default(AgentCapabilityMode.DIRECT))
  skillUseMode!: AgentCapabilityMode;

  @ZodColumn({ type: 'varchar', default: AgentCapabilityMode.DIRECT }, z.enum(AgentCapabilityMode).default(AgentCapabilityMode.DIRECT))
  mcpUseMode!: AgentCapabilityMode;

  @ZodColumn({ type: 'varchar', default: ToolExecutionMode.SYNC }, z.enum(ToolExecutionMode).default(ToolExecutionMode.SYNC))
  toolExecutionMode!: ToolExecutionMode;

  /**
   * When false (default), the body of each directly-attached skill's `SKILL.md` is omitted from
   * the assembled system context; only the skill name/description remain visible.
   */
  @ZodColumn({ type: 'boolean', default: false }, z.boolean().default(false))
  injectSkillMarkdown!: boolean;

  /**
   * When false (default), automatic Knowledge context retrieval is skipped for this agent even if
   * it has active Knowledge Lab bindings (workspace knowledge tools are unaffected).
   */
  @ZodColumn({ type: 'boolean', default: false }, z.boolean().default(false))
  injectKnowledgeContext!: boolean;

  @ManyToOne(() => ModelEntity, { nullable: true, onDelete: 'SET NULL' })
  model?: Relation<ModelEntity> | null;

  @ZodColumn({ type: 'simple-json', default: '[]' }, z.array(UuidSchema).default([]))
  fallbackModelIds!: UUID[];

  fallbackModels?: Relation<ModelEntity>[];

  @ManyToOne(() => AcpProviderEntity, { nullable: true, onDelete: 'SET NULL' })
  acpProvider?: Relation<AcpProviderEntity> | null;

  @ZodColumn({ type: 'simple-json', default: '[]' }, z.array(UuidSchema).default([]))
  fallbackAcpProviderIds!: UUID[];

  fallbackAcpProviders?: Relation<AcpProviderEntity>[];

  /** Hydrated at query time by the repository — not persisted. */
  resolvedExecutionSequence?: ResolvedExecutionEntry[];

  /** Policy engine references hydrated independently from the legacy backend queue. */
  resolvedCognitiveEngines?: ResolvedExecutionEntry[];

  @ZodColumn({ type: 'varchar', default: AgentScopeType.GLOBAL }, z.enum(AgentScopeType).default(AgentScopeType.GLOBAL))
  scopeType!: AgentScopeType;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  scopeProjectId?: UUID | null;

  @ZodColumn({ type: 'float', nullable: true }, z.number().nullable().optional())
  temperature?: number | null;

  @ZodColumn({ type: 'float', nullable: true }, z.number().nullable().optional())
  topP?: number | null;

  @ZodColumn({ type: 'float', nullable: true }, z.number().nullable().optional())
  presencePenalty?: number | null;

  @ZodColumn({ type: 'float', nullable: true }, z.number().nullable().optional())
  frequencyPenalty?: number | null;

  @ZodColumn({ type: 'float', nullable: true }, z.number().min(0).max(1).nullable().optional())
  reasoningEffort?: number | null;

  @ZodColumn({ type: 'varchar', default: AgentContextStrategy.SLIDING_WINDOW }, z.enum(AgentContextStrategy).default(AgentContextStrategy.SLIDING_WINDOW))
  contextStrategy!: AgentContextStrategy;

  /** Null keeps the original execution fields authoritative for legacy Agents. */
  @ZodColumn({ type: 'simple-json', nullable: true }, CognitivePolicySchema.nullable().optional())
  cognitivePolicy?: CognitivePolicy | null;

  /** Named runtime profile; `inherit` or null uses project defaults only. */
  @ZodColumn({ type: 'varchar', nullable: true }, AgentRuntimeProfileIdSchema.nullable().optional())
  runtimeProfile?: AgentRuntimeProfileId | null;

  /** Sparse per-behavior deltas merged after project settings and profile materialization. */
  @ZodColumn({ type: 'simple-json', nullable: true }, AgentRuntimeBehaviorOverridesSchema)
  runtimeBehaviorOverrides?: AgentRuntimeBehaviorOverrides | null;

  /** Null preserves the existing controller choice for legacy agents. */
  @ZodColumn({ type: 'varchar', nullable: true }, z.enum(ExecutionStrategy).nullable().optional())
  executionStrategy?: ExecutionStrategy | null;

  /** Optional fast decision model (System 1). Null preserves legacy generative-only behavior. */
  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  decisionModelId?: UUID | null;

  @ZodColumn({ type: 'varchar', default: DecisionMode.NONE }, z.enum(DecisionMode).default(DecisionMode.NONE))
  decisionMode!: DecisionMode;

  /** Per-agent System 1 thresholds, enabled domains, and runtime tuning. Null uses module defaults. */
  @ZodColumn({ type: 'simple-json', nullable: true }, DecisionPolicySchema.nullable().optional())
  decisionPolicy?: z.infer<typeof DecisionPolicySchema> | null;

  /** Hydrated at query time from `decisionModelId` — not persisted. */
  decisionModel?: Relation<DecisionModelEntity> | null;

  @OneToMany(
    () => ToolCallPermissionEntity,
    (permission) => permission.agent,
  )
  toolCallPermissions!: Relation<ToolCallPermissionEntity>[];

  /** Knowledge Labs bound to this agent — used as primary knowledge context during execution. */
  @ZodColumn({ type: 'simple-json', default: '[]' }, z.array(UuidSchema).default([]))
  knowledgeLabIds!: UUID[];

  @OneToMany(
    () => AgentKnowledgeLabBindingEntity,
    (binding) => binding.agent,
  )
  knowledgeLabBindings!: Relation<AgentKnowledgeLabBindingEntity>[];
}
