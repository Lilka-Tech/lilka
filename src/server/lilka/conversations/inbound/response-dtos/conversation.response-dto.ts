import { z } from 'zod';
import { ConversationDto } from '../../domain/dtos/conversation.dto';

export namespace ConversationResponseDto {
  export const ConversationListItemResponse = z.object({
    id: z.string(),
    title: z.string(),
    kind: ConversationDto.Kind,
    surface: ConversationDto.Surface,
    targetId: z.string(),
    targetName: z.string().nullable().optional(),
    pinned: z.boolean(),
    projectId: z.string().nullable().optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
  });

  export const ConversationResponse = ConversationListItemResponse.extend({
    messages: z.array(ConversationDto.Message),
  });

  export const ConversationListResponse = z.array(ConversationListItemResponse);

  export const ShareLinkResponse = z.object({
    token: z.string(),
    expiresAt: z.coerce.date(),
  });

  export const ResolvedShareResponse = z.object({
    title: z.string(),
    kind: ConversationDto.Kind,
    surface: ConversationDto.Surface.optional(),
    targetId: z.string(),
    messages: z.array(ConversationDto.Message),
    nextCursor: z.number().nullable(),
    totalMessages: z.number(),
    expiresAt: z.coerce.date(),
  });

  export const ForkFromShareResponse = z.object({
    id: z.string(),
  });

  export const QueryConversationsOutput = ConversationListResponse;
  export const QueryConversationByIdOutput = ConversationResponse.nullable();
  export const QueryResolveShareLinkOutput = ResolvedShareResponse;
  export const MutationCreateConversationOutput = ConversationResponse;
  export const MutationUpdateConversationOutput = ConversationResponse.nullable();
  export const MutationDeleteConversationOutput = z.object({ success: z.boolean() });
  export const MutationAppendMessageOutput = ConversationResponse;
  export const MutationCreateShareLinkOutput = ShareLinkResponse;
  export const MutationForkFromShareOutput = ForkFromShareResponse;
}

export type ConversationResponse = z.infer<typeof ConversationResponseDto.ConversationResponse>;
export type ConversationListItemResponse = z.infer<typeof ConversationResponseDto.ConversationListItemResponse>;
