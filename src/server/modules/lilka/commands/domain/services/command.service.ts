import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { DeleteResult, Repository } from 'typeorm';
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

@Injectable()
export class CommandService {
  constructor(
    @InjectRepository(CommandEntity)
    private readonly repository: Repository<CommandEntity>,
    private readonly eventEmitter: EventEmitter2,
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

    const saved = await this.repository.save(command);
    this.eventEmitter.emit('command.created', saved);
    return saved;
  }

  async updateCommand(data: CommandUpdateData): Promise<CommandEntity | null> {
    const { id, ...payload } = data;
    await this.repository.update(id, payload);
    const result = await this.queryCommandById(id);
    if (result) this.eventEmitter.emit('command.updated', result);
    return result;
  }

  async deleteCommand(id: string): Promise<DeleteResult> {
    const result = await this.repository.delete(id);
    this.eventEmitter.emit('command.deleted', id);
    return result;
  }
}
