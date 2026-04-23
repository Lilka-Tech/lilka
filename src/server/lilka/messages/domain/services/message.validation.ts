import { BadRequestException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { MediaTypeHelper } from '../helpers/media-type.helper';
import type { AgentSnapshot } from '../types/agent-snapshot.type';
import type { ModelSnapshot } from '../types/model-snapshot.type';
import type { ParsedUserPrompt } from '../types/parsed-user-prompt.type';
import type { TaskSnapshot } from '../types/task-snapshot.type';
import type { UserSettingsSnapshot } from '../types/user-settings-snapshot.type';

@Injectable()
export class MessageValidationService {
  validateTaskExists(task: TaskSnapshot | null, taskId: string): asserts task is TaskSnapshot {
    if (!task) {
      throw new NotFoundException(`Task ${taskId} not found`);
    }
  }

  validateAgentExists(agent: AgentSnapshot | null, agentId: string): asserts agent is AgentSnapshot {
    if (!agent) {
      throw new NotFoundException(`Agent ${agentId} not found`);
    }
  }

  validateUserSettingsLoaded(settings: UserSettingsSnapshot | null, error: Error | null): asserts settings is UserSettingsSnapshot {
    if (error || !settings) {
      throw new InternalServerErrorException(error?.message ?? 'Failed to load user settings');
    }
  }

  validateAgentHasModel(agent: AgentSnapshot): ModelSnapshot {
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
