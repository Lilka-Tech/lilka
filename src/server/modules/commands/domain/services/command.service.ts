import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { TextStreamPart, ToolSet } from 'ai';
import type { SubagentStreamEvent } from '@/server/modules/messages/outbound/types/subagent.type';
import { DeleteResult, Repository } from 'typeorm';
import { ExecutionService } from '@/server/modules/execution/domain/services/execution.service';
import { MessageService } from '@/server/modules/messages/domain/services/message.service';
import { CommandEntity } from '../entities/command.entity';

export interface CommandCreateData {
  name: string;
  description: string;
  agentId: string;
  inputTemplate?: string;
}

export interface CommandUpdateData extends Partial<CommandCreateData> {
  id: string;
}

export interface CommandExecutionRequest {
  commandId: string;
  input: string;
}

@Injectable()
export class CommandService {
  constructor(
    @InjectRepository(CommandEntity)
    private readonly repository: Repository<CommandEntity>,
    private readonly messageService: MessageService,
    private readonly executionService: ExecutionService,
  ) {}

  async queryCommands(): Promise<CommandEntity[]> {
    return this.repository.find({ relations: ['agent'] });
  }

  async queryCommandById(id: string): Promise<CommandEntity | null> {
    return this.repository.findOne({ where: { id }, relations: ['agent'] });
  }

  async queryCommandsByAgent(agentId: string): Promise<CommandEntity[]> {
    return this.repository.find({ where: { agent: { id: agentId } } });
  }

  async createCommand(data: CommandCreateData): Promise<CommandEntity> {
    const command = this.repository.create({
      name: data.name,
      description: data.description,
      agent: { id: data.agentId } as unknown as CommandEntity['agent'],
      inputTemplate: data.inputTemplate,
    });

    return this.repository.save(command);
  }

  async updateCommand(data: CommandUpdateData): Promise<CommandEntity | null> {
    await this.repository.update(data.id, data);
    return this.queryCommandById(data.id);
  }

  async deleteCommand(id: string): Promise<DeleteResult> {
    return await this.repository.delete(id);
  }

  async *executeCommand(data: CommandExecutionRequest): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent> {
    const command = await this.queryCommandById(data.commandId);
    if (!command) throw new Error(`Command ${data.commandId} not found`);

    let input = data.input;
    if (command.inputTemplate) {
      if (command.inputTemplate.includes('{{input}}')) {
        input = command.inputTemplate.replace('{{input}}', data.input);
      } else {
        input = `${command.inputTemplate}\n${data.input}`;
      }
    }

    const response = this.messageService.generateStream(command.agent, {
      userPrompt: input,
      conversationId: randomUUID(),
    });

    const output = yield* response;

    await this.executionService.createExecution({
      type: 'command',
      commandId: command.id,
      input,
      output,
    });
  }
}
