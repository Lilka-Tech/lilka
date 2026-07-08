import { z } from 'zod';

export const OfficeDocumentToMarkdownSchema = z.object({
  path: z.string(),
  projectRoot: z.string().optional(),
});

export const OfficeMarkdownToDocumentSchema = z.object({
  markdown: z.string(),
  format: z.enum(['docx', 'pptx']),
});

export const OfficeMarkdownResponseSchema = z.object({ markdown: z.string() });
export const OfficeBinaryResponseSchema = z.object({ base64: z.string() });

export type OfficeDocumentToMarkdownInput = z.infer<typeof OfficeDocumentToMarkdownSchema>;
export type OfficeMarkdownToDocumentInput = z.infer<typeof OfficeMarkdownToDocumentSchema>;
