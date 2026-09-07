import { z } from 'zod';
import { AgencyBaseSchema, AgencySnapshotSchema } from '@/server/lilka/agencies/domain/dtos/agency.dto';
import type { UUID } from '@/server/shared/types/uuid';
import { createEntitySchemas } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { AgencyVersionEntity } from '../../domain/entities/agency-version.entity';

export const AgencyVersionSchemas = createEntitySchemas(AgencyVersionEntity, {
  omitFromCreate: ['id', 'version'],
  omitFromUpdate: ['id', 'version'],
});

export const CreateAgencyVersionSchema = AgencyVersionSchemas.create.omit({
  parentAgency: true,
});

export const UpdateAgencyVersionSchema = z
  .object({
    id: UuidSchema,
  })
  .and(
    AgencyVersionSchemas.patch.omit({
      id: true,
      version: true,
      parentAgency: true,
    }),
  );

export const SetCurrentAgencyVersionSchema = z.object({
  id: UuidSchema,
  agencyId: UuidSchema,
});

export const SaveAsNewAgencyVersionSchema = z.object({
  agencyId: UuidSchema,
});

export const QueryAgencyVersionByIdSchema = z.object({
  id: UuidSchema,
});

export const QueryAgencyVersionsByAgencyIdSchema = z.object({
  agencyId: UuidSchema,
});

export const DeleteAgencyVersionSchema = z.object({
  id: UuidSchema,
});

export const DeleteAgencyVersionResponseSchema = z.object({
  success: z.boolean(),
});

const AgencyVersionShallowResponseSchema = AgencyVersionSchemas.full.omit({
  parentAgency: true,
});

const AgencyVersionAgencySummarySchema = AgencyBaseSchema;

export const AgencyVersionResponseSchema = z.object({
  id: UuidSchema,
  agencyId: UuidSchema,
  version: z.number().int().nonnegative(),
  snapshotJson: AgencySnapshotSchema,
  isCurrent: z.boolean(),
  agency: AgencyVersionAgencySummarySchema.nullable().optional(),
});

export const AgencyVersionListResponseSchema = z.array(AgencyVersionResponseSchema);

export type CreateAgencyVersionInput = z.infer<typeof CreateAgencyVersionSchema>;

export type UpdateAgencyVersionInput = z.infer<typeof UpdateAgencyVersionSchema> & {
  id: UUID;
};

export type QueryAgencyVersionByIdInput = z.infer<typeof QueryAgencyVersionByIdSchema>;
export type QueryAgencyVersionsByAgencyIdInput = z.infer<typeof QueryAgencyVersionsByAgencyIdSchema>;
export type DeleteAgencyVersionInput = z.infer<typeof DeleteAgencyVersionSchema>;

export type AgencyVersionResponse = z.infer<typeof AgencyVersionResponseSchema>;
export type AgencyVersionListResponse = z.infer<typeof AgencyVersionListResponseSchema>;
export type DeleteAgencyVersionResponse = z.infer<typeof DeleteAgencyVersionResponseSchema>;

export type FullAgencyVersion = z.infer<typeof AgencyVersionShallowResponseSchema>;
export type SetCurrentAgencyVersionInput = z.infer<typeof SetCurrentAgencyVersionSchema>;
export type SaveAsNewAgencyVersionInput = z.infer<typeof SaveAsNewAgencyVersionSchema>;
