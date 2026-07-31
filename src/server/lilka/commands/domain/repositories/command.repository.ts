import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial, type QueryDeepPartialEntity, Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import type { UUID } from '@/server/shared/types/uuid';
import { CommandEntity } from '../entities/command.entity';

@Injectable()
export class CommandRepository {
  constructor(
    @InjectRepository(CommandEntity)
    private readonly repository: Repository<CommandEntity>,
    @InjectRepository(ProjectEntity)
    private readonly projects: Repository<ProjectEntity>,
    @InjectPinoLogger(CommandRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async findAllCommands(projectId: string): Promise<CommandEntity[]> {
    this.logger.info(`Querying commands for project ${projectId}`);

    const commands = await this.repository.find({ where: { projectId: projectId as UUID } });

    this.logger.info(`Found ${commands.length} commands`);

    return commands;
  }

  async findCommandById(projectId: string, id: string): Promise<CommandEntity> {
    this.logger.info(`Querying command with id ${id}`);

    const command = await this.repository.findOne({
      where: { id: id as UUID, projectId: projectId as UUID },
    });

    if (!command) {
      this.logger.info(`Command with id ${id} not found`);
      throw new NotFoundException(`Command with id ${id} not found`);
    }

    this.logger.info(`Command with id ${id} found`);

    return command;
  }

  async createCommand(data: DeepPartial<CommandEntity>): Promise<CommandEntity> {
    this.logger.info(`Creating command with name ${data.name}`);
    if (!data.projectId) throw new NotFoundException('Command projectId is required');
    const project = await this.projects.findOne({ where: { id: data.projectId as UUID } });
    if (!project) throw new NotFoundException(`Project with id ${data.projectId} not found`);

    const command = await this.repository.save(this.repository.create(data));

    this.logger.info(`Command with id ${command.id} created`);

    return command;
  }

  async updateCommand(projectId: string, id: string, data: DeepPartial<CommandEntity>): Promise<CommandEntity> {
    this.logger.info(`Updating command with id ${id}`);
    await this.findCommandById(projectId, id);
    const { projectId: _ignored, ...scopedData } = data;
    await this.repository.update({ id: id as UUID, projectId: projectId as UUID }, scopedData as QueryDeepPartialEntity<CommandEntity>);

    this.logger.info(`Command with id ${id} updated`);

    return await this.findCommandById(projectId, id);
  }

  async deleteCommand(projectId: string, id: string): Promise<CommandEntity> {
    this.logger.info(`Deleting command with id ${id}`);

    const command = await this.findCommandById(projectId, id);

    await this.repository.delete({ id: id as UUID, projectId: projectId as UUID });

    this.logger.info(`Command with id ${id} deleted`);

    return command;
  }
}
