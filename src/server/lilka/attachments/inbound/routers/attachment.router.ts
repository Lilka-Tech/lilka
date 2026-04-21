import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Router } from 'nestjs-trpc';
import { MutationUploadAttachmentInput, type UploadAttachmentInput } from '../../domain/dtos/attachment.dto';
import { UploadAttachmentUseCase } from '../../domain/use-cases/upload-attachment.use-case';
import { AttachmentResponseDto } from '../response-dtos/attachment.response-dto';

@Router({ alias: 'attachmentRouter' })
export class AttachmentRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly uploadAttachmentUseCase: UploadAttachmentUseCase,
  ) {}

  @Mutation({
    input: MutationUploadAttachmentInput,
    output: AttachmentResponseDto.MutationUploadAttachmentOutput,
  })
  async uploadAttachment(@Input() data: UploadAttachmentInput) {
    this.logger.info(`input=${JSON.stringify({ name: data.name, mimeType: data.mimeType, size: data.dataBase64.length })}`);
    try {
      const entity = await this.uploadAttachmentUseCase.execute(data);
      const result = {
        id: entity.id,
        name: entity.name,
        mimeType: entity.mimeType,
        size: entity.size,
        createdAt: entity.createdAt,
      };
      this.logger.info('completed');
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
