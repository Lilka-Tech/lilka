import type { DeepPartial } from 'typeorm';
import { z } from 'zod';
import { AgencyBaseSchema, CreateAgencySchema } from '@/server/lilka/agencies/domain/dtos/agency.dto';
import type { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

export { CreateAgencySchema };

export const UpdateAgencySchema = AgencyBaseSchema.omit({ id: true })
  .partial()
  .extend({
    id: UuidSchema,
    name: z.string().trim().min(1).optional(),
  })
  .strip();

export const QueryAgencyByIdSchema = z.object({
  id: UuidSchema,
});

export const QueryAgenciesByProjectSchema = z.object({
  projectId: UuidSchema,
});

export const QueryAgenciesByIdsSchema = z.object({
  ids: z.array(UuidSchema),
});

export const CopyAgencyToProjectSchema = z.object({
  agencyId: UuidSchema,
  targetProjectId: UuidSchema,
});

export const DeleteAgencySchema = z.object({
  id: UuidSchema,
});

export const PublishAgencyCloudArtifactSchema = z.object({
  agencyId: UuidSchema,
  tenantId: UuidSchema,
  accessToken: z.string().min(1),
  sourceVersion: z.string().trim().min(1).optional(),
  secrets: z.array(z.string().regex(/^[A-Z][A-Z0-9_]{1,127}$/)).optional(),
  allowHosts: z.array(z.string().regex(/^[a-z0-9.-]+$/i)).optional(),
});

export const PublishAgencyCloudArtifactResponseSchema = z.object({
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  status: z.string().min(1),
});

export const DeleteAgencyResponseSchema = z.object({
  success: z.boolean(),
});

const FullAgencySchema = AgencyBaseSchema;

export const AgencyStepSummarySchema = z
  .object({
    id: UuidSchema,
    agencyId: UuidSchema,
    agentId: UuidSchema.nullable().optional(),
    subAgencyId: UuidSchema.nullable().optional(),
    allowedNextStepIds: z.array(z.string().uuid()).optional(),
    parentId: UuidSchema.nullable().optional(),
    name: z.string(),
  })
  .passthrough();

export const AgencyResponseSchema = AgencyBaseSchema.extend({
  projectId: UuidSchema.nullable().optional(),
  parentAgency: z
    .lazy(() => FullAgencySchema)
    .nullable()
    .optional(),
  childAgencies: z.array(z.lazy(() => FullAgencySchema)).optional(),
  steps: z.array(AgencyStepSummarySchema).optional(),
});

export const AgencyListResponseSchema = z.array(AgencyResponseSchema);

export const ImportMarketplacePackageInputSchema = z.object({
  source: z.object({ catalog: z.enum(['public', 'paid']), catalogId: z.string().min(1), version: z.string().min(1), digest: z.string().min(1) }).optional(),
  packageJson: z.record(z.string(), z.unknown()),
  projectId: UuidSchema,
});

export const ImportMarketplacePackageOutputSchema = z.object({
  migration: z.string().optional(),
  success: z.boolean(),
  type: z.enum(['agent', 'agency']),
  agentId: UuidSchema.optional(),
  agencyId: UuidSchema.optional(),
  agentIds: z.array(UuidSchema),
  projectId: UuidSchema.optional(),
});

export type CreateAgencyInput = z.infer<typeof CreateAgencySchema>;

export type UpdateAgencyInput = z.infer<typeof UpdateAgencySchema> &
  DeepPartial<AgencyEntity> & {
    id: UUID;
  };

export type QueryAgencyByIdInput = z.infer<typeof QueryAgencyByIdSchema>;
export type QueryAgenciesByProjectInput = z.infer<typeof QueryAgenciesByProjectSchema>;
export type QueryAgenciesByIdsInput = z.infer<typeof QueryAgenciesByIdsSchema>;
export type CopyAgencyToProjectInput = z.infer<typeof CopyAgencyToProjectSchema>;
export type DeleteAgencyInput = z.infer<typeof DeleteAgencySchema>;
export type PublishAgencyCloudArtifactInput = z.infer<typeof PublishAgencyCloudArtifactSchema>;
export type PublishAgencyCloudArtifactResponse = z.infer<typeof PublishAgencyCloudArtifactResponseSchema>;

export type AgencyResponse = z.infer<typeof AgencyResponseSchema>;
export type AgencyListResponse = z.infer<typeof AgencyListResponseSchema>;
export type DeleteAgencyResponse = z.infer<typeof DeleteAgencyResponseSchema>;
export type FullAgency = z.infer<typeof FullAgencySchema>;
export type ImportMarketplacePackageInput = z.infer<typeof ImportMarketplacePackageInputSchema>;
export type ImportMarketplacePackageOutput = z.infer<typeof ImportMarketplacePackageOutputSchema>;
