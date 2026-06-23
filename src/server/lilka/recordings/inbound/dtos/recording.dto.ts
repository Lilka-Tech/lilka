import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

export const ListRecordingsInput = z.object({ projectId: UuidSchema });
export const CreateRecordingInput = z.object({
  projectId: UuidSchema,
  name: z.string().max(255),
  durationMs: z.number().int().positive(),
  data: z.string().max(67_108_864),
  sources: z.array(z.object({ type: z.enum(['display', 'audio']), label: z.string().max(100) })).optional(),
});
export const DeleteRecordingInput = z.object({ id: UuidSchema });

export const RecordingResponseSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  filename: z.string(),
  durationMs: z.number(),
  fileSize: z.number(),
  sources: z
    .array(z.object({ type: z.string(), label: z.string() }))
    .nullable()
    .optional(),
  createdAt: z.date(),
});

export const RecordingListResponseSchema = z.array(RecordingResponseSchema);

export type ListRecordingsInputType = z.infer<typeof ListRecordingsInput>;
export type CreateRecordingInputType = z.infer<typeof CreateRecordingInput>;
export type DeleteRecordingInputType = z.infer<typeof DeleteRecordingInput>;
