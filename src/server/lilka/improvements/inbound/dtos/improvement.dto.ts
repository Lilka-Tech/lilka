import { z } from 'zod';
import { ImprovementPolicyMode } from '@/server/shared/enums/improvements/improvement-policy-mode.enum';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementSignalType } from '@/server/shared/enums/improvements/improvement-signal-type.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { ImprovementPolicyEntity } from '../../domain/entities/improvement-policy.entity';
import type { ImprovementProposalEntity } from '../../domain/entities/improvement-proposal.entity';
import type { ImprovementRevisionEntity } from '../../domain/entities/improvement-revision.entity';
import type { ImprovementSignalEntity } from '../../domain/entities/improvement-signal.entity';

const JsonRecordSchema = z.record(z.string(), z.unknown());
const ScopeSchema = z.object({
  scopeType: z.enum(MemoryScopeType),
  scopeId: z.uuid().nullable().optional(),
});
const ImprovementPolicyTargetTypeSchema = z.enum([ImprovementTargetType.AGENT_PROMPT, ImprovementTargetType.SKILL, ImprovementTargetType.AGENCY]);
const ImprovementWritableTargetTypeSchema = z.enum([
  ImprovementTargetType.AGENT_PROMPT,
  ImprovementTargetType.AGENCY,
  ImprovementTargetType.SKILL,
  ImprovementTargetType.SKILL_FILE,
]);

export const QueryImprovementPoliciesSchema = ScopeSchema.partial().extend({ targetType: ImprovementPolicyTargetTypeSchema.optional() }).optional();
export const UpdateImprovementPolicySchema = ScopeSchema.extend({
  targetType: ImprovementPolicyTargetTypeSchema,
  mode: z.enum(ImprovementPolicyMode),
  inactivityTimeoutMinutes: z.number().int().positive().nullable().optional(),
  evaluationEnabled: z.boolean().optional(),
});

export const CreateImprovementSignalSchema = ScopeSchema.extend({
  type: z.enum(ImprovementSignalType),
  content: z.string().min(1).max(50_000),
  source: z.string().nullable().optional(),
  conversationId: z.uuid().nullable().optional(),
  messageId: z.uuid().nullable().optional(),
  taskId: z.uuid().nullable().optional(),
  stepId: z.uuid().nullable().optional(),
  metadata: JsonRecordSchema.nullable().optional(),
});
export const QueryImprovementSignalsSchema = ScopeSchema.partial()
  .extend({ take: z.number().int().positive().max(200).optional() })
  .optional();

export const CreateImprovementProposalSchema = ScopeSchema.extend({
  targetType: ImprovementWritableTargetTypeSchema,
  targetId: z.uuid().nullable().optional(),
  targetField: z.string().nullable().optional(),
  title: z.string().min(1).max(200),
  rationale: z.string().min(1).max(50_000),
  proposedChange: JsonRecordSchema,
  signalId: z.uuid().nullable().optional(),
  metadata: JsonRecordSchema.nullable().optional(),
});
export const QueryImprovementProposalsSchema = ScopeSchema.partial()
  .extend({
    status: z.enum(ImprovementProposalStatus).optional(),
    take: z.number().int().positive().max(200).optional(),
  })
  .optional();
export const ProposalIdSchema = z.object({ id: z.uuid() });
export const QueryImprovementRevisionsSchema = z
  .object({
    proposalId: z.uuid().optional(),
    targetId: z.uuid().optional(),
    take: z.number().int().positive().max(200).optional(),
  })
  .optional();

export const ImprovementPolicyResponseSchema = z.object({
  id: z.uuid(),
  scopeType: z.enum(MemoryScopeType),
  scopeId: z.string().nullable(),
  targetType: z.enum(ImprovementTargetType),
  mode: z.enum(ImprovementPolicyMode),
  inactivityTimeoutMinutes: z.number().nullable(),
  evaluationEnabled: z.boolean(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export const ImprovementSignalResponseSchema = z.object({
  id: z.uuid(),
  type: z.enum(ImprovementSignalType),
  scopeType: z.enum(MemoryScopeType),
  scopeId: z.string().nullable(),
  content: z.string(),
  source: z.string().nullable().optional(),
  conversationId: z.string().nullable().optional(),
  messageId: z.string().nullable().optional(),
  taskId: z.string().nullable().optional(),
  stepId: z.string().nullable().optional(),
  metadata: JsonRecordSchema.nullable().optional(),
  createdAt: z.coerce.date(),
});
export const ImprovementProposalResponseSchema = z.object({
  id: z.uuid(),
  scopeType: z.enum(MemoryScopeType),
  scopeId: z.string().nullable(),
  targetType: z.enum(ImprovementTargetType),
  targetId: z.string().nullable().optional(),
  targetField: z.string().nullable().optional(),
  title: z.string(),
  rationale: z.string(),
  proposedChange: JsonRecordSchema,
  status: z.enum(ImprovementProposalStatus),
  signalId: z.string().nullable().optional(),
  metadata: JsonRecordSchema.nullable().optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export const ImprovementRevisionResponseSchema = z.object({
  id: z.uuid(),
  proposalId: z.string().nullable().optional(),
  targetType: z.enum(ImprovementTargetType),
  targetId: z.string().nullable().optional(),
  beforeSnapshot: JsonRecordSchema.nullable().optional(),
  afterSnapshot: JsonRecordSchema.nullable().optional(),
  appliedBy: z.enum(['auto', 'user']),
  source: z.string().nullable().optional(),
  createdAt: z.coerce.date(),
});

export const ImprovementPolicyListResponseSchema = z.array(ImprovementPolicyResponseSchema);
export const ImprovementSignalListResponseSchema = z.array(ImprovementSignalResponseSchema);
export const ImprovementProposalListResponseSchema = z.array(ImprovementProposalResponseSchema);
export const ImprovementRevisionListResponseSchema = z.array(ImprovementRevisionResponseSchema);

export type QueryImprovementPoliciesInput = z.infer<typeof QueryImprovementPoliciesSchema>;
export type UpdateImprovementPolicyInput = z.infer<typeof UpdateImprovementPolicySchema>;
export type CreateImprovementSignalInput = z.infer<typeof CreateImprovementSignalSchema>;
export type QueryImprovementSignalsInput = z.infer<typeof QueryImprovementSignalsSchema>;
export type CreateImprovementProposalInput = z.infer<typeof CreateImprovementProposalSchema>;
export type QueryImprovementProposalsInput = z.infer<typeof QueryImprovementProposalsSchema>;
export type ProposalIdInput = z.infer<typeof ProposalIdSchema>;
export type QueryImprovementRevisionsInput = z.infer<typeof QueryImprovementRevisionsSchema>;

export function toPolicyResponse(entity: ImprovementPolicyEntity) {
  return {
    id: entity.id,
    scopeType: entity.scopeType,
    scopeId: entity.scopeId ?? null,
    targetType: entity.targetType,
    mode: entity.mode,
    inactivityTimeoutMinutes: entity.inactivityTimeoutMinutes ?? 10,
    evaluationEnabled: entity.evaluationEnabled ?? true,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

export function toSignalResponse(entity: ImprovementSignalEntity) {
  return {
    id: entity.id,
    type: entity.type,
    scopeType: entity.scopeType,
    scopeId: entity.scopeId ?? null,
    content: entity.content,
    source: entity.source ?? null,
    conversationId: entity.conversationId ?? null,
    messageId: entity.messageId ?? null,
    taskId: entity.taskId ?? null,
    stepId: entity.stepId ?? null,
    metadata: entity.metadata ?? null,
    createdAt: entity.createdAt,
  };
}

export function toProposalResponse(entity: ImprovementProposalEntity) {
  return {
    id: entity.id,
    scopeType: entity.scopeType,
    scopeId: entity.scopeId ?? null,
    targetType: entity.targetType,
    targetId: entity.targetId ?? null,
    targetField: entity.targetField ?? null,
    title: entity.title,
    rationale: entity.rationale,
    proposedChange: entity.proposedChange,
    status: entity.status,
    signalId: entity.signalId ?? null,
    metadata: entity.metadata ?? null,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

export function toRevisionResponse(entity: ImprovementRevisionEntity) {
  return {
    id: entity.id,
    proposalId: entity.proposalId ?? null,
    targetType: entity.targetType,
    targetId: entity.targetId ?? null,
    beforeSnapshot: entity.beforeSnapshot ?? null,
    afterSnapshot: entity.afterSnapshot ?? null,
    appliedBy: entity.appliedBy,
    source: entity.source ?? null,
    createdAt: entity.createdAt,
  };
}
