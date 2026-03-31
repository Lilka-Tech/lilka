import { Injectable } from '@nestjs/common';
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
}
