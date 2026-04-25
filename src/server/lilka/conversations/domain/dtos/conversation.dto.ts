import { z } from 'zod';

export namespace ConversationDto {
  export const Kind = z.enum(['agent', 'agency']);

  export const ToolCall = z.object({
    name: z.string().max(200),
    input: z.string().max(100_000),
    output: z.string().max(200_000).optional(),
  });

  export const AttachmentRef = z.object({
    id: z.uuid(),
    name: z.string().max(260),
    mimeType: z.string().max(200),
    size: z.number().int().nonnegative(),
  });

  export const Message = z.object({
    role: z.enum(['user', 'assistant', 'system', 'tool']),
    content: z.string().max(100_000),
    toolCalls: z.array(ToolCall).max(50).optional(),
    attachments: z.array(AttachmentRef).max(10).optional(),
    handoff: z.string().max(500).optional(),
    cost: z.string().max(50).optional(),
    tokens: z.string().max(50).optional(),
    durationMs: z.number().optional(),
    createdAt: z.string(),
  });

  export const CreateInput = z.object({
    title: z.string().min(1).max(200),
    kind: Kind,
    targetId: z.uuid(),
  });

  export const UpdateInput = z.object({
    id: z.uuid(),
    title: z.string().min(1).max(200).optional(),
    pinned: z.boolean().optional(),
  });

  export const AppendMessageInput = z.object({
    conversationId: z.uuid(),
    message: Message,
  });

  export const StreamAssistantReplyInput = z.object({
    conversationId: z.uuid(),
    userPrompt: z.string().min(1).max(100_000),
    attachments: z.array(AttachmentRef).max(10).optional(),
  });

  export const GetByIdInput = z.object({ id: z.uuid() });
  export const DeleteInput = z.object({ id: z.uuid() });

  export const CreateShareLinkInput = z.object({
    conversationId: z.uuid(),
    ttlDays: z.number().int().min(1).max(30).default(7),
  });

  export const ResolveShareLinkInput = z.object({
    token: z.string().min(16).max(128),
  });

  export const ForkFromShareInput = z.object({
    token: z.string().min(16).max(128),
  });

  export const MutationCreateConversationInput = CreateInput;
  export const MutationUpdateConversationInput = UpdateInput;
  export const MutationDeleteConversationInput = DeleteInput;
  export const MutationAppendMessageInput = AppendMessageInput;
  export const MutationCreateShareLinkInput = CreateShareLinkInput;
  export const MutationForkFromShareInput = ForkFromShareInput;
  export const QueryConversationByIdInput = GetByIdInput;
  export const QueryResolveShareLinkInput = ResolveShareLinkInput;
  export const SubscriptionStreamAssistantReplyInput = StreamAssistantReplyInput;
}

export type CreateConversationInput = z.infer<typeof ConversationDto.CreateInput>;
export type UpdateConversationInput = z.infer<typeof ConversationDto.UpdateInput>;
export type AppendMessageInput = z.infer<typeof ConversationDto.AppendMessageInput>;
export type StreamAssistantReplyInput = z.infer<typeof ConversationDto.StreamAssistantReplyInput>;
export type ConversationKindInput = z.infer<typeof ConversationDto.Kind>;
export type ConversationMessageInput = z.infer<typeof ConversationDto.Message>;

export const ConversationKindSchema = ConversationDto.Kind;
export const ConversationMessageSchema = ConversationDto.Message;
export const CreateConversationSchema = ConversationDto.CreateInput;
export const UpdateConversationSchema = ConversationDto.UpdateInput;
export const AppendMessageSchema = ConversationDto.AppendMessageInput;
export const MutationCreateConversationInput = ConversationDto.MutationCreateConversationInput;
export const MutationUpdateConversationInput = ConversationDto.MutationUpdateConversationInput;
export const MutationDeleteConversationInput = ConversationDto.MutationDeleteConversationInput;
export const MutationAppendMessageInput = ConversationDto.MutationAppendMessageInput;
export const MutationCreateShareLinkInput = ConversationDto.MutationCreateShareLinkInput;
export const MutationForkFromShareInput = ConversationDto.MutationForkFromShareInput;
export const QueryConversationByIdInput = ConversationDto.QueryConversationByIdInput;
export const QueryResolveShareLinkInput = ConversationDto.QueryResolveShareLinkInput;
export const SubscriptionStreamAssistantReplyInput = ConversationDto.SubscriptionStreamAssistantReplyInput;

export const AgentModelRefSchema = z.object({
  name: z.string(),
  provider: z
    .object({
      name: z.string().optional(),
      apiKey: z.string().optional(),
      baseUrl: z.string().optional(),
    })
    .optional(),
});
export type AgentModelRef = z.infer<typeof AgentModelRefSchema>;

export const AgentDetailsSchema = z.object({
  id: z.string(),
  systemPrompt: z.string().nullable().optional(),
  model: AgentModelRefSchema.nullable().optional(),
  temperature: z.number().nullable().optional(),
  maxTokens: z.number().nullable().optional(),
  topP: z.number().nullable().optional(),
  presencePenalty: z.number().nullable().optional(),
  frequencyPenalty: z.number().nullable().optional(),
});
export type AgentDetails = z.infer<typeof AgentDetailsSchema>;

export type ConversationCreateData = z.infer<typeof ConversationDto.CreateInput>;
export type ConversationUpdateData = z.infer<typeof ConversationDto.UpdateInput>;
export type ConversationAppendMessageData = z.infer<typeof ConversationDto.AppendMessageInput>;
export type ConversationMessage = z.infer<typeof ConversationDto.Message>;

export type TaskProgressChunk = {
  taskId: string;
  type: 'text-delta' | 'error' | 'done' | (string & {});
  text?: string;
};

export const UserProfileRefSchema = z.object({ id: z.string() });
export type UserProfileRef = z.infer<typeof UserProfileRefSchema>;

export const UserSettingsDefaultsSchema = z.object({
  defaultTemperature: z.number(),
  defaultMaxTokens: z.number().optional(),
  defaultTopP: z.number().optional(),
  defaultPresencePenalty: z.number().optional(),
  defaultFrequencyPenalty: z.number().optional(),
  defaultTimeout: z.number().optional(),
});
export type UserSettingsDefaults = z.infer<typeof UserSettingsDefaultsSchema>;

export const CreateAgencyTaskInputSchema = z.object({
  userPrompt: z.string(),
  agencyId: z.string(),
  userProfileId: z.string(),
});
export type CreateAgencyTaskInput = z.infer<typeof CreateAgencyTaskInputSchema>;

export const CreatedTaskRefSchema = z.object({ id: z.string() });
export type CreatedTaskRef = z.infer<typeof CreatedTaskRefSchema>;
