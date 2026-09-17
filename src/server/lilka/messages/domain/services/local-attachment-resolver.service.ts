import { basename } from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { TranscriptionService } from '@/server/lilka/tools/application/services/transcription.service';
import { FileContentHelper } from '@/server/shared/helpers/file-content.helper';
import type { MimeType } from '@/server/shared/helpers/mime.helper';
import type { LocalAttachmentRef, ParsedUserPrompt } from '@/server/shared/types/message-generation.type';
import { FileContentContract } from '../contracts/file-content.contract';

@Injectable()
export class LocalAttachmentResolverService {
  constructor(
    @InjectPinoLogger(LocalAttachmentResolverService.name)
    private readonly logger: PinoLogger,
    private readonly fileContentContract: FileContentContract,
    private readonly transcriptionService: TranscriptionService,
  ) {}

  async resolve(attachments: LocalAttachmentRef[], model?: ModelEntity | null): Promise<ParsedUserPrompt[]> {
    this.logger.info(`Attachments for resolution: ${JSON.stringify({ count: attachments.length, model: model?.name ?? 'text-fallback' })}`);

    const parts: ParsedUserPrompt[] = [];
    for (const attachment of attachments) {
      parts.push(await this.resolveOne(attachment, model));
    }

    this.logger.info(`Completed parts: ${parts.length}`);

    return parts;
  }

  private async resolveOne(attachment: LocalAttachmentRef, model?: ModelEntity | null): Promise<ParsedUserPrompt> {
    const stat = await this.fileContentContract.stat(attachment.path);

    if (!stat.isFile) {
      throw new BadRequestException(`Attachment "${attachment.path}" is not a file`);
    }

    const file = await this.fileContentContract.readBinary(attachment.path);

    const modality = FileContentHelper.toModality(file.mimeType);
    if (modality === 'audio' && !model?.inputModalities?.includes('audio')) {
      const result = await this.transcriptionService.transcribeAudio({ path: attachment.path });
      return {
        type: 'text',
        text: `[Transcrição de ${basename(attachment.path)} · Whisper ${result.model}]\n${result.transcript}`,
      };
    }

    const delivery = modality !== 'text' && model?.inputModalities?.includes(modality) ? 'native' : 'text';
    const dataUrl = `data:${file.mimeType};base64,${file.base64}`;

    return {
      type: 'file',
      mediaType: file.mimeType,
      url: delivery === 'native' ? dataUrl : `file://${attachment.path}`,
      delivery,
      ...(delivery === 'native' || modality === 'image' ? { dataUrl } : {}),
      ...(delivery === 'text' ? { textPreview: this.toTextPreview(file.base64, file.mimeType) } : {}),
      name: basename(attachment.path),
      path: attachment.path,
      size: stat.size,
    };
  }

  private toTextPreview(base64: string, mimeType: MimeType): string | undefined {
    if (!FileContentHelper.isTextPreviewable(mimeType)) return undefined;

    return Buffer.from(base64, 'base64').toString('utf8');
  }
}
