import { z } from 'zod';
import { ConversationDto } from '../../domain/dtos/conversation.dto';

export namespace ConversationResponseDto {
  export const ConversationListItemResponse = z.object({
    id: z.string(),
    title: z.string(),
    kind: ConversationDto.Kind,
    targetId: z.string(),
    targetName: z.string().nullable().optional(),
    pinned: z.boolean(),
    createdAt: z.string(),
    updatedAt: z.string(),
  });

  export const ConversationResponse = ConversationListItemResponse.extend({
    messages: z.array(ConversationDto.Message),
  });

  export const ConversationListResponse = z.array(ConversationListItemResponse);

  export const QueryConversationsOutput = ConversationListResponse;
  export const QueryConversationByIdOutput = ConversationResponse.nullable();
  export const MutationCreateConversationOutput = ConversationResponse;
  export const MutationUpdateConversationOutput = ConversationResponse.nullable();
  export const MutationDeleteConversationOutput = z.object({ success: z.boolean() });
  export const MutationAppendMessageOutput = ConversationResponse;
}

export type ConversationResponse = z.infer<typeof ConversationResponseDto.ConversationResponse>;
export type ConversationListItemResponse = z.infer<typeof ConversationResponseDto.ConversationListItemResponse>;
