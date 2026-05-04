import { t, publicProcedure } from "../trpc-instance";
import { QueryConversationsInput, QueryConversationByIdInput, MutationCreateConversationInput, MutationUpdateConversationInput, MutationDeleteConversationInput, MutationAppendMessageInput, MutationCreateShareLinkInput, QueryResolveShareLinkInput, MutationForkFromShareInput, SubscriptionStreamAssistantReplyInput } from "@/server/lilka/conversations/domain/dtos/conversation.dto";
import { ConversationResponseDto } from "@/server/lilka/conversations/inbound/response-dtos/conversation.response-dto";

export const conversationRouter = t.router({
  queryConversations: publicProcedure
    .input(QueryConversationsInput)
    .output(ConversationResponseDto.QueryConversationsOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryConversationById: publicProcedure
    .input(QueryConversationByIdInput)
    .output(ConversationResponseDto.QueryConversationByIdOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createConversation: publicProcedure
    .input(MutationCreateConversationInput)
    .output(ConversationResponseDto.MutationCreateConversationOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  updateConversation: publicProcedure
    .input(MutationUpdateConversationInput)
    .output(ConversationResponseDto.MutationUpdateConversationOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  deleteConversation: publicProcedure
    .input(MutationDeleteConversationInput)
    .output(ConversationResponseDto.MutationDeleteConversationOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  appendMessage: publicProcedure
    .input(MutationAppendMessageInput)
    .output(ConversationResponseDto.MutationAppendMessageOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createShareLink: publicProcedure
    .input(MutationCreateShareLinkInput)
    .output(ConversationResponseDto.MutationCreateShareLinkOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  resolveShareLink: publicProcedure
    .input(QueryResolveShareLinkInput)
    .output(ConversationResponseDto.QueryResolveShareLinkOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  forkFromShare: publicProcedure
    .input(MutationForkFromShareInput)
    .output(ConversationResponseDto.MutationForkFromShareOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  streamAssistantReply: publicProcedure
    .input(SubscriptionStreamAssistantReplyInput)
    .subscription(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
