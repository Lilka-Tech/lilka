import * as path from 'node:path';
import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { resolveLilkaDataDirectory } from '../../../../shared/helpers/lilka-data-directory';
import type { RecordingEntity } from '../../domain/entities/recording.entity';

export function recordingFilePath(projectId: string, filename: string): string {
  return path.join(resolveLilkaDataDirectory(), 'recordings', projectId, filename);
}

export const ListRecordingsInput = z.object({ projectId: UuidSchema });
export const CreateRecordingInput = z.object({
  projectId: UuidSchema,
  name: z.string().trim().min(1).max(255),
  durationMs: z.number().int().positive(),
  data: z.string().max(67_108_864),
  sources: z.array(z.object({ type: z.enum(['display', 'audio']), label: z.string().max(100) })).optional(),
});
export const DeleteRecordingInput = z.object({ id: UuidSchema, projectId: UuidSchema });

export const RecordingResponseSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  filename: z.string(),
  filePath: z.string(),
  folderPath: z.string().nullable().optional(),
  hasTranscript: z.boolean().default(false),
  kind: z.string().default('screen'),
  bundleDir: z.string().nullable().optional(),
  audioScope: z.string().nullable().optional(),
  summary: z.string().nullable().optional(),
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
export type RecordingResponseType = z.infer<typeof RecordingResponseSchema>;

export function toRecordingResponse(entity: RecordingEntity, options?: { hasTranscript?: boolean }): RecordingResponseType {
  const filePath = recordingFilePath(entity.projectId, entity.filename);
  return {
    id: entity.id,
    projectId: entity.projectId,
    name: entity.name,
    filename: entity.filename,
    filePath,
    folderPath: entity.bundleDir ?? null,
    hasTranscript: options?.hasTranscript ?? false,
    kind: entity.kind || 'screen',
    bundleDir: entity.bundleDir ?? null,
    audioScope: entity.audioScope ?? null,
    summary: entity.summary ?? null,
    durationMs: entity.durationMs,
    fileSize: entity.fileSize,
    sources: entity.sources ?? null,
    createdAt: entity.createdAt,
  };
}

// Reconstructed contracts: recording settings and transcripts.
export const RecordingSettingsInput = z.object({ projectId: UuidSchema });
export const RecordingSettingsResponseSchema = z.object({ autoTranscribe: z.boolean(), recordingsDir: z.string().optional() });
export const RecordingTranscriptInput = z.object({ id: UuidSchema, projectId: UuidSchema });
export const RecordingTranscriptResponseSchema = z.object({ content: z.string() });
export const SaveRecordingTranscriptInput = z.object({ id: UuidSchema, projectId: UuidSchema, content: z.string().max(10_000_000) });
export const TranscribeRecordingResponseSchema = z.object({ status: z.string(), error: z.string().nullable().optional() });
export const UpdateRecordingSettingsInput = z.object({ projectId: UuidSchema, autoTranscribe: z.boolean() });
