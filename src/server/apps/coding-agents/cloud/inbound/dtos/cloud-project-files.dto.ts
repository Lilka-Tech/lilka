import { z } from 'zod';

/** A file's content travels over the wire as base64; the router decodes it to bytes. */
export const ProjectFileInputSchema = z.object({
  path: z.string().min(1).max(1024),
  contentBase64: z.string(),
});
export type ProjectFileInput = z.infer<typeof ProjectFileInputSchema>;

export const PublishProjectFilesInputSchema = z.object({
  projectId: z.string().min(1),
  files: ProjectFileInputSchema.array().min(1),
});
export type PublishProjectFilesInput = z.infer<typeof PublishProjectFilesInputSchema>;

export const PullProjectFilesInputSchema = z.object({
  projectId: z.string().min(1),
});
export type PullProjectFilesInput = z.infer<typeof PullProjectFilesInputSchema>;

export const PushProjectFileInputSchema = z.object({
  projectId: z.string().min(1),
  file: ProjectFileInputSchema,
  baseVersion: z.number().int().min(0),
});
export type PushProjectFileInput = z.infer<typeof PushProjectFileInputSchema>;

export const DeleteProjectFilesInputSchema = z.object({
  projectId: z.string().min(1),
});
export type DeleteProjectFilesInput = z.infer<typeof DeleteProjectFilesInputSchema>;

export const ProjectFileManifestEntrySchema = z.object({
  path: z.string(),
  checksum: z.string(),
  size: z.number(),
  version: z.number(),
  state: z.enum(['active', 'read_only', 'archived']),
});

export const PublishProjectFilesOutputSchema = z.object({
  files: ProjectFileManifestEntrySchema.array(),
});

export const PullProjectFilesOutputSchema = z.object({
  files: ProjectFileManifestEntrySchema.array(),
});

export const PushProjectFileOutputSchema = z.object({
  status: z.enum(['ok', 'conflict']),
  version: z.number(),
});

export const DeleteProjectFilesOutputSchema = z.object({
  deleted: z.number(),
});
