import type { z } from 'zod';
import type { ConversationDto } from '../dtos/conversation.dto';

export type ConversationCreateData = z.infer<typeof ConversationDto.CreateInput>;
export type ConversationUpdateData = z.infer<typeof ConversationDto.UpdateInput>;
export type ConversationAppendMessageData = z.infer<typeof ConversationDto.AppendMessageInput>;
export type ConversationMessage = z.infer<typeof ConversationDto.Message>;
