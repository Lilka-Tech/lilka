import { Injectable } from '@nestjs/common';
import { AttachmentReaderService } from '@/server/lilka/attachments/domain/services/attachment-reader.service';
import { EnvAdapter } from '@/server/shared/infrastructure/env/env.adapter';
import { AttachmentReaderContract } from '../../domain/contracts/attachment-reader.contract';
import { ConversationMessageContent, type ConversationMessageContentPart } from '../../domain/dtos/conversation.dto';

@Injectable()
export class AttachmentReaderAdapter implements AttachmentReaderContract {
  constructor(
    private readonly attachmentReader: AttachmentReaderService,
    private readonly env: EnvAdapter,
  ) {}

  async hydrateContentParts(
    prompt: string,
    attachments: Array<{ id: string; name: string; mimeType: string; size: number }> | undefined,
    userProfileId: string,
  ): Promise<ConversationMessageContentPart[]> {
    const parts: ConversationMessageContentPart[] = ConversationMessageContent.text(prompt);
    if (!attachments?.length) return parts;

    const multimodalEnabled = this.env.getOrDefault<string>('MULTIMODAL_ATTACHMENTS_ENABLED', 'true') !== 'false';
    if (!multimodalEnabled) {
      return [
        ...parts,
        ...attachments.map((attachment) => ({
          type: 'file' as const,
          attachmentId: attachment.id,
          name: attachment.name,
          mimeType: attachment.mimeType,
          size: attachment.size,
        })),
      ];
    }

    const hydrated = await this.attachmentReader.readMany(
      attachments.map((attachment) => attachment.id),
      userProfileId,
    );
    return [
      ...parts,
      ...hydrated.map((attachment) =>
        attachment.mimeType.startsWith('image/')
          ? {
              type: 'image' as const,
              attachmentId: attachment.id,
              name: attachment.name,
              mimeType: attachment.mimeType,
              size: attachment.size,
              dataUrl: attachment.dataUrl,
            }
          : {
              type: 'file' as const,
              attachmentId: attachment.id,
              name: attachment.name,
              mimeType: attachment.mimeType,
              size: attachment.size,
              textPreview: attachment.textPreview,
            },
      ),
    ];
  }
}
