import { z } from 'zod';

const AttachmentResponse = z.object({
  id: z.string(),
  name: z.string(),
  mimeType: z.string(),
  size: z.number(),
  createdAt: z.coerce.date(),
});

export class AttachmentResponseDto {
  static readonly AttachmentResponse = AttachmentResponse;
  static readonly MutationUploadAttachmentOutput = AttachmentResponse;
}

export type AttachmentResponseType = z.infer<typeof AttachmentResponse>;
