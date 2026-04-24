import type { ConversationMessageContentPart } from '../dtos/conversation.dto';

export abstract class AttachmentReaderContract {
  abstract hydrateContentParts(
    prompt: string,
    attachments: Array<{ id: string; name: string; mimeType: string; size: number }> | undefined,
    userProfileId: string,
  ): Promise<ConversationMessageContentPart[]>;
}
