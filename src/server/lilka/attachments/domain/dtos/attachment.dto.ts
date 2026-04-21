import { z } from 'zod';

export namespace AttachmentDto {
  // 10 MB ceiling — larger uploads should take a different route (streaming).
  // Rejecting at the DTO layer avoids OOM risks from malicious base64 blobs.
  export const MAX_UPLOAD_SIZE_BYTES = 10 * 1024 * 1024;
  // base64 balloons by ~4/3, plus slack.
  export const MAX_BASE64_LENGTH = Math.ceil(MAX_UPLOAD_SIZE_BYTES * 1.4);

  export const UploadAttachmentInput = z.object({
    name: z.string().min(1).max(260),
    mimeType: z.string().min(1).max(200),
    dataBase64: z.string().min(1).max(MAX_BASE64_LENGTH),
  });

  export const MutationUploadAttachmentInput = UploadAttachmentInput;
}

export type UploadAttachmentInput = z.infer<typeof AttachmentDto.UploadAttachmentInput>;

export const UploadAttachmentInput = AttachmentDto.UploadAttachmentInput;
export const MutationUploadAttachmentInput = AttachmentDto.MutationUploadAttachmentInput;
