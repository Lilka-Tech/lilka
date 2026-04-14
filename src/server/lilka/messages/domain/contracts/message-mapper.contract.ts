import type { CallSettings, ModelMessage } from 'ai';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { MessageEntity } from '../entities/message.entity';
import { ParsedUserPrompt } from '../types/parsed-user-prompt.type';

export abstract class MessageMapperContract {
  abstract parseUserPromptFilesParts(prompt: string): ParsedUserPrompt[];
  abstract toModelMessages(
    currentPrompt: ParsedUserPrompt[],
    history: MessageEntity[],
  ): ModelMessage[];
  abstract mapGenerationSettings(
    agent: AgentEntity | undefined,
    userSettings: UserSettingsEntity,
  ): CallSettings;
}
