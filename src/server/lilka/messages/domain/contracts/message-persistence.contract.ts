import type { ParsedUserPrompt } from '../dtos/messages.dto';

export abstract class MessagePersistenceContract {
  abstract persistUserMessage(taskId: string, prompt: ParsedUserPrompt[]): Promise<void>;
  abstract persistAssistantMessage(taskId: string, content: string): Promise<void>;
}
