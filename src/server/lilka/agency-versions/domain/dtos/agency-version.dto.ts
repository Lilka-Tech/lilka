import { z } from 'zod';

export namespace AgencyVersionDto {
  export const StepSnapshot = z.object({
    name: z.string(),
    description: z.string().nullable(),
    order: z.number(),
    agentId: z.string().nullable(),
    subAgencyId: z.string().nullable(),
    parentStepName: z.string().nullable(),
    returnToStepName: z.string().nullable(),
    isQualityGate: z.boolean(),
    maxRetries: z.number(),
    numberOfReexecutions: z.number().nullable(),
  });

  export const Snapshot = z.object({
    name: z.string(),
    description: z.string(),
    outputPath: z.string().nullable(),
    outputFormat: z.string(),
    enableDirectChat: z.boolean(),
    steps: z.array(StepSnapshot),
  });

  export const Item = z.object({
    id: z.string().uuid(),
    agencyId: z.string().uuid(),
    versionLabel: z.string(),
    message: z.string(),
    authorName: z.string(),
    runCount: z.number(),
    createdAt: z.string(),
    isCurrent: z.boolean(),
  });

  export const Detail = Item.extend({ snapshot: Snapshot });

  export const ListResponse = z.array(Item);

  export const ListByAgencyInput = z.object({ agencyId: z.string().uuid() });
  export const GetByIdInput = z.object({ id: z.string().uuid() });

  export const CreateInput = z.object({
    agencyId: z.string().uuid(),
    versionLabel: z.string().min(1).max(20).optional(),
    message: z.string().min(1).max(500),
    authorName: z.string().min(1).max(100),
  });

  export const RevertInput = z.object({ versionId: z.string().uuid() });

  export const DiffInput = z.object({
    fromVersionId: z.string().uuid(),
    toVersionId: z.string().uuid(),
  });

  export const DiffResponse = z.object({
    additions: z.array(StepSnapshot),
    removals: z.array(StepSnapshot),
    modifications: z.array(
      z.object({
        name: z.string(),
        changes: z.array(z.object({ field: z.string(), from: z.string(), to: z.string() })),
      }),
    ),
    metadataChanges: z.array(z.object({ field: z.string(), from: z.string(), to: z.string() })),
  });
}

export type StepSnapshotInput = z.infer<typeof AgencyVersionDto.StepSnapshot>;
export type SnapshotInput = z.infer<typeof AgencyVersionDto.Snapshot>;
export type CreateAgencyVersionInput = z.infer<typeof AgencyVersionDto.CreateInput>;
export type RevertAgencyVersionInput = z.infer<typeof AgencyVersionDto.RevertInput>;
export type DiffAgencyVersionsInput = z.infer<typeof AgencyVersionDto.DiffInput>;
export type ListAgencyVersionsInput = z.infer<typeof AgencyVersionDto.ListByAgencyInput>;
export type GetAgencyVersionByIdInput = z.infer<typeof AgencyVersionDto.GetByIdInput>;
export type DiffAgencyVersionsResponse = z.infer<typeof AgencyVersionDto.DiffResponse>;

export const StepSnapshotDataSchema = z.object({
  name: z.string(),
  description: z.string().nullable(),
  order: z.number(),
  agentId: z.string().nullable(),
  subAgencyId: z.string().nullable(),
  parentStepName: z.string().nullable(),
  returnToStepName: z.string().nullable(),
  isQualityGate: z.boolean(),
  maxRetries: z.number(),
  numberOfReexecutions: z.number().nullable(),
});
export type StepSnapshotData = z.infer<typeof StepSnapshotDataSchema>;

export const SnapshotDataSchema = z.object({
  name: z.string(),
  description: z.string(),
  outputPath: z.string().nullable(),
  outputFormat: z.string(),
  enableDirectChat: z.boolean(),
  steps: z.array(StepSnapshotDataSchema),
});
export type SnapshotData = z.infer<typeof SnapshotDataSchema>;
