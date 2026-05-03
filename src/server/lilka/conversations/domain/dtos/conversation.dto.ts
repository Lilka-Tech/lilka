import { z } from 'zod';

export namespace ConversationDto {
  export const Kind = z.enum(['agent', 'agency']);
  export const Surface = z.enum(['chat', 'code', 'cowork', 'playground']);

  export const ToolCall = z.object({
    id: z.string().max(200).optional(),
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

  export const TextPart = z.object({
    type: z.literal('text'),
    text: z.string().max(100_000),
  });

  export const ImagePart = z.object({
    type: z.literal('image'),
    attachmentId: z.uuid(),
    name: z.string().max(260),
    mimeType: z.string().max(200),
    size: z.number().int().nonnegative(),
    dataUrl: z.string().max(20_000_000).optional(),
  });

  export const FilePart = z.object({
    type: z.literal('file'),
    attachmentId: z.uuid(),
    name: z.string().max(260),
    mimeType: z.string().max(200),
    size: z.number().int().nonnegative(),
    textPreview: z.string().max(20_000).optional(),
  });

  export const MessageContentPart = z.discriminatedUnion('type', [TextPart, ImagePart, FilePart]);
  export const MessageContent = z.array(MessageContentPart).max(50);

  export const MessageRenderTextPart = z.object({
    type: z.literal('text'),
    text: z.string().max(100_000),
    agentName: z.string().max(200).optional(),
    stepName: z.string().max(200).optional(),
  });

  export const MessageRenderReasoningPart = z.object({
    type: z.literal('reasoning'),
    text: z.string().max(100_000),
    isActive: z.boolean().optional(),
    agentName: z.string().max(200).optional(),
    stepName: z.string().max(200).optional(),
  });

  export const MessageRenderToolCallPart = z.object({
    type: z.literal('tool-call'),
    id: z.string().max(200).optional(),
    name: z.string().max(200),
    input: z.string().max(100_000),
    output: z.string().max(200_000).optional(),
    agentName: z.string().max(200).optional(),
    stepName: z.string().max(200).optional(),
  });

  export const MessageRenderPart = z.discriminatedUnion('type', [MessageRenderTextPart, MessageRenderReasoningPart, MessageRenderToolCallPart]);

  function hasRenderableContent(parts: z.infer<typeof MessageContent>): boolean {
    return parts.some((part) => part.type !== 'text' || part.text.trim().length > 0);
  }

  function hasRenderableParts(parts: z.infer<typeof MessageRenderPart>[] | undefined): boolean {
    return Boolean(parts?.some((part) => part.type === 'tool-call' || part.text.trim().length > 0));
  }

  export const Message = z
    .object({
      role: z.enum(['user', 'assistant', 'system', 'tool']),
      content: z.union([z.string().max(100_000), MessageContent]).transform((content) => ConversationMessageContent.normalize(content)),
      toolCalls: z.array(ToolCall).max(50).optional(),
      parts: z.array(MessageRenderPart).max(200).optional(),
      attachments: z.array(AttachmentRef).max(10).optional(),
      handoff: z.string().max(500).optional(),
      cost: z.string().max(50).optional(),
      tokens: z.string().max(50).optional(),
      durationMs: z.number().optional(),
      createdAt: z.string(),
    })
    .superRefine((message, ctx) => {
      if (hasRenderableContent(message.content) || message.toolCalls?.length || hasRenderableParts(message.parts)) return;
      ctx.addIssue({ code: 'custom', path: ['content'], message: 'Message content must include text, an attachment, or tool activity' });
    });

  export const CreateInput = z.object({
    title: z.string().min(1).max(200),
    kind: Kind,
    surface: Surface.optional(),
    targetId: z.uuid(),
    projectId: z.string().uuid().optional(),
  });

  export const UpdateInput = z.object({
    id: z.uuid(),
    title: z.string().min(1).max(200).optional(),
    targetId: z.uuid().optional(),
    pinned: z.boolean().optional(),
    projectId: z.string().uuid().nullable().optional(),
  });

  export const AppendMessageInput = z.object({
    conversationId: z.uuid(),
    message: Message,
  });

  export const StreamAssistantReplyInput = z.object({
    conversationId: z.uuid(),
    agentId: z.uuid().optional(),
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
    cursor: z.number().int().min(0).optional(),
    limit: z.number().int().min(1).max(100).default(100),
  });

  export const ForkFromShareInput = z.object({
    token: z.string().min(16).max(128),
    requesterIp: z.string().max(100).optional(),
  });

  export const QueryConversationsInput = z.object({
    projectId: z.string().uuid().optional(),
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
export type ConversationSurfaceInput = z.infer<typeof ConversationDto.Surface>;
export type ConversationMessageInput = z.infer<typeof ConversationDto.Message>;
export type ConversationMessageContentPart = z.infer<typeof ConversationDto.MessageContentPart>;
export type ConversationMessageRenderPart = z.infer<typeof ConversationDto.MessageRenderPart>;

export const ConversationKindSchema = ConversationDto.Kind;
export const ConversationSurfaceSchema = ConversationDto.Surface;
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
export const QueryConversationsInput = ConversationDto.QueryConversationsInput;
export const QueryResolveShareLinkInput = ConversationDto.QueryResolveShareLinkInput;
export const SubscriptionStreamAssistantReplyInput = ConversationDto.SubscriptionStreamAssistantReplyInput;

export const AgentModelRefSchema = z.object({
  name: z.string(),
  pricePerMTokensIn: z.number().nullable().optional(),
  pricePerMTokensOut: z.number().nullable().optional(),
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

export class ConversationMessageContent {
  static normalize(content: string | ConversationMessageContentPart[]): ConversationMessageContentPart[] {
    if (typeof content === 'string') {
      return content.trim().length > 0 ? [{ type: 'text', text: content }] : [{ type: 'text', text: '' }];
    }
    return content;
  }

  static text(text: string): ConversationMessageContentPart[] {
    return [{ type: 'text', text }];
  }

  static toPlainText(content: string | ConversationMessageContentPart[] | null | undefined): string {
    if (!content) return '';
    if (typeof content === 'string') return content;
    return content
      .map((part) => {
        if (part.type === 'text') return part.text;
        return `[arquivo: ${part.name}]`;
      })
      .filter(Boolean)
      .join('\n');
  }
}

export type TaskProgressChunk = {
  taskId: string;
  stepId?: string;
  stepName?: string;
  agentName?: string;
  type: 'text-delta' | 'reasoning' | 'tool-call' | 'tool-result' | 'step-start' | 'step-done' | 'quality-gate-result' | 'error' | 'done' | (string & {});
  text?: string;
  toolName?: string;
  args?: unknown;
  result?: unknown;
  passed?: boolean;
  feedback?: string;
  attempt?: number;
  maxRetries?: number;
  returnToStepId?: string;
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

export const TaskExecutionMetricsSchema = z.object({
  tokensIn: z.number().nullable().optional(),
  tokensOut: z.number().nullable().optional(),
  costUsd: z.number().nullable().optional(),
  durationMs: z.number().nullable().optional(),
});
export type TaskExecutionMetrics = z.infer<typeof TaskExecutionMetricsSchema>;

export const MessageStreamContextSchema = z.object({
  currentPath: z.string().optional(),
});

export const MessageStreamInputSchema = z.object({
  taskId: z.uuid(),
  userPrompt: z.string().min(1),
  agentId: z.uuid(),
  content: ConversationDto.MessageContent.optional(),
  context: MessageStreamContextSchema.optional(),
});

export type MessageStreamInput = z.infer<typeof MessageStreamInputSchema> & {
  abortSignal?: AbortSignal;
};

export type MessageStreamEvent =
  | { type: 'subagent-start'; subagentId: string; depth: number; role: string }
  | { type: 'subagent-text-delta'; subagentId: string; depth: number; text: string }
  | { type: 'subagent-tool-call'; subagentId: string; depth: number; toolName: string; args: unknown }
  | { type: 'subagent-done'; subagentId: string; depth: number; result: string }
  | { type: 'subagent-error'; subagentId: string; depth: number; error: string };
