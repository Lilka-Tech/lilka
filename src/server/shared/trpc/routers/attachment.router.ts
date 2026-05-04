import { t, publicProcedure } from "../trpc-instance";
import { MutationUploadAttachmentInput } from "@/server/lilka/attachments/domain/dtos/attachment.dto";
import { AttachmentResponseDto } from "@/server/lilka/attachments/inbound/response-dtos/attachment.response-dto";

export const attachmentRouter = t.router({
  uploadAttachment: publicProcedure
    .input(MutationUploadAttachmentInput)
    .output(AttachmentResponseDto.MutationUploadAttachmentOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
