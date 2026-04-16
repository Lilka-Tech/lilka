import { BadRequestException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { MediaTypeHelper } from '../helpers/media-type.helper';
import type { ParsedUserPrompt } from '../types/parsed-user-prompt.type';

@Injectable()
export class MessageValidationService {
  validateTaskExists(task: TaskEntity | null, taskId: string): asserts task is TaskEntity {
    if (!task) {
      throw new NotFoundException(`Task ${taskId} not found`);
    }
  }

  validateAgentExists(agent: AgentEntity | null, agentId: string): asserts agent is AgentEntity {
    if (!agent) {
      throw new NotFoundException(`Agent ${agentId} not found`);
    }
  }

  validateUserSettingsLoaded(settings: UserSettingsEntity | null, error: Error | null): asserts settings is UserSettingsEntity {
    if (error || !settings) {
      throw new InternalServerErrorException(error?.message ?? 'Failed to load user settings');
    }
  }

  validateAgentHasModel(agent: AgentEntity): ModelEntity {
    const model = agent.model;
    if (!model) {
      throw new NotFoundException('Agent model not found');
    }
    return model;
  }

  validateInputModalities(parts: ParsedUserPrompt[], model: { inputModalities?: string[] }): void {
    const inputModalities = model.inputModalities;
    if (!inputModalities) return;

    for (const part of parts) {
      if (part.type !== 'file') continue;
      const requiredModality = MediaTypeHelper.toModality(part.mediaType);
      if (requiredModality && !inputModalities.includes(requiredModality)) {
        throw new BadRequestException(`Este agente não suporta ${requiredModality} como input. Modalidades suportadas: ${inputModalities.join(', ')}`);
      }
    }
  }
}
