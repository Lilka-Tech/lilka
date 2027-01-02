import { Entity, ManyToOne, OneToMany, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { z } from 'zod';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { AgentKnowledgeLabBindingEntity } from '@/server/lilka/knowledge-labs/domain/entities/agent-knowledge-lab-binding.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { RateLimitSwitchPolicy } from '@/server/shared/enums/ai/rate-limit-switch-policy.enum';
import { type AgentIoProfile, NullableAgentIoProfileSchema } from '@/server/shared/specialized-agents/agent-io-profile.schema';
import { type AgentDefaultResponse, AgentDefaultResponsesSchema } from '@/server/shared/types/agent-default-response';
import { type AgentExplorationConfig, NullableAgentExplorationConfigSchema } from '@/server/shared/types/decision-exploration';
import { type ExecutionBackendEntry, ExecutionSequenceSchema, type ResolvedExecutionEntry } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';
import { ZodColumn, ZodProperty } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableJsonObjectSchema, NullableStringSchema, NullableUuidSchema } from '@/server/shared/zod/zod.schema';
import { type AgentCapabilityModelsConfig, NullableAgentCapabilityModelsSchema } from '@/shared/models/capability-defaults.schema';

@Entity()
export class AgentEntity {
  /** Runtime-only policy for the Lilka Free facade; never persisted or user-configurable. */
  lilkaFreeRouting?: boolean;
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
    hooks?: {
      copied: number;
      disabled: number;
      omittedScopes: Array<'project' | 'user'>;
      remappedReferences: Array<{ sourceId: string; targetId: string }>;
    };
  };
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'varchar', default: AgentType.INTERNAL }, z.enum(AgentType).default(AgentType.INTERNAL))
  type!: AgentType;

  @ZodColumn({ type: 'varchar', default: AgentCognitiveKind.SYSTEM_2 }, z.enum(AgentCognitiveKind).default(AgentCognitiveKind.SYSTEM_2))
  cognitiveKind!: AgentCognitiveKind;

  @ZodColumn({}, z.string().min(1))
  name!: string;

  @ZodColumn({ type: 'text', default: '' }, z.string().max(20_000).optional().default(''))
  description!: string;

  @ZodColumn({ type: 'text', nullable: true }, z.string().nullable().optional())
  systemPrompt?: string | null;

  @ZodColumn({ type: 'simple-json', default: '[]' }, AgentDefaultResponsesSchema.default([]))
  defaultResponses!: AgentDefaultResponse[];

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
   * Ordered queue of execution backends. LLM models may define fallback entries;
   * an ACP connection is always a standalone single engine (length === 1) with no
   * fallback to or from other backends.
   */
  @ZodColumn({ type: 'simple-json', default: '[]' }, ExecutionSequenceSchema)
  executionSequence!: ExecutionBackendEntry[];

  @ZodColumn({ type: 'varchar', default: AgentCapabilityMode.DISCOVERY }, z.enum(AgentCapabilityMode).default(AgentCapabilityMode.DISCOVERY))
  toolUseMode!: AgentCapabilityMode;

  @ZodColumn({ type: 'varchar', default: AgentCapabilityMode.DISCOVERY }, z.enum(AgentCapabilityMode).default(AgentCapabilityMode.DISCOVERY))
  skillUseMode!: AgentCapabilityMode;

  @ZodColumn({ type: 'varchar', default: AgentCapabilityMode.DISCOVERY }, z.enum(AgentCapabilityMode).default(AgentCapabilityMode.DISCOVERY))
  mcpUseMode!: AgentCapabilityMode;

  @ZodColumn({ type: 'varchar', default: ToolExecutionMode.SYNC }, z.enum(ToolExecutionMode).default(ToolExecutionMode.SYNC))
  toolExecutionMode!: ToolExecutionMode;

  /**
   * When true (default), the body of each directly-attached skill's `SKILL.md` is injected into
   * the assembled system context; when false, only the skill name/description remain visible.
   */
  @ZodColumn({ type: 'boolean', default: true }, z.boolean().default(true))
  injectSkillMarkdown!: boolean;

  /** When true, the runtime instructs the model it may emit A2UI v0.9 JSONL in assistant replies. */
  @ZodColumn({ type: 'boolean', default: true }, z.boolean().default(true))
  generativeUiEnabled!: boolean;

  /**
   * When true (default), automatic Knowledge context retrieval (hybrid semantic search) runs for
   * this agent when it has active Knowledge Lab bindings (workspace knowledge tools are unaffected).
   */
  @ZodColumn({ type: 'boolean', default: true }, z.boolean().default(true))
  injectKnowledgeContext!: boolean;

  /**
   * When true (default), the project memory is retrieved and injected into the context on each
   * user message. Gates the default `project-memory` injection hook for this agent.
   */
  @ZodColumn({ type: 'boolean', default: true }, z.boolean().default(true))
  injectProjectMemory!: boolean;

  /**
   * When true (default), the user memory is retrieved and injected into the context on each user
   * message. Gates the default `user-memory` injection hook for this agent.
   */
  @ZodColumn({ type: 'boolean', default: true }, z.boolean().default(true))
  injectUserMemory!: boolean;

  @ManyToOne(() => ModelEntity, { nullable: true, onDelete: 'SET NULL' })
  model?: Relation<ModelEntity> | null;

  @ZodColumn({ type: 'simple-json', default: '[]' }, z.array(UuidSchema).default([]))
  fallbackModelIds!: UUID[];

  fallbackModels?: Relation<ModelEntity>[];

  @ManyToOne(() => AcpProviderEntity, { nullable: true, onDelete: 'SET NULL' })
  acpProvider?: Relation<AcpProviderEntity> | null;

  /** Present when this agent is a 1:1 managed direct projection of an AcpProviderEntity (`AgentType.ACP_DIRECT`). */
  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  managedAcpProviderId?: UUID | null;

  /** Hydrated at query time by the repository — not persisted. */
  resolvedExecutionSequence?: ResolvedExecutionEntry[];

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

  @ZodColumn({ type: 'varchar', nullable: true }, z.enum(RateLimitSwitchPolicy).nullable().optional())
  rateLimitSwitchPolicy?: RateLimitSwitchPolicy | null;

  @OneToMany(
    () => ToolCallPermissionEntity,
    (permission) => permission.agent,
  )
  toolCallPermissions!: Relation<ToolCallPermissionEntity>[];

  /**
   * Optional specialized-agent I/O profile (versioned output contract, response source/mapping and
   * logical integration requirements). Null/absent keeps the legacy behavior. Never stores secrets.
   */
  @ZodColumn({ type: 'simple-json', nullable: true }, NullableAgentIoProfileSchema)
  ioProfile?: AgentIoProfile | null;

  /** Optional System 1 decision-exploration controls for pure `choice`-model agents. */
  @ZodColumn({ type: 'simple-json', nullable: true }, NullableAgentExplorationConfigSchema)
  explorationConfig?: AgentExplorationConfig | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableAgentCapabilityModelsSchema)
  capabilityModels?: AgentCapabilityModelsConfig | null;

  /** Knowledge Labs bound to this agent — used as primary knowledge context during execution. */
  @ZodColumn({ type: 'simple-json', default: '[]' }, z.array(UuidSchema).default([]))
  knowledgeLabIds!: UUID[];

  @OneToMany(
    () => AgentKnowledgeLabBindingEntity,
    (binding) => binding.agent,
  )
  knowledgeLabBindings!: Relation<AgentKnowledgeLabBindingEntity>[];
}
