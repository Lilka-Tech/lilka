import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { CommandEntity } from '../entities/command.entity';
import { CommandRepository } from '../repositories/command.repository';

@Injectable()
export class CopyCommandToProjectUseCase {
  constructor(
    @InjectPinoLogger(CopyCommandToProjectUseCase.name)
    private readonly logger: PinoLogger,
    private readonly commandRepository: CommandRepository,
  ) {}

  async execute(sourceProjectId: UUID, commandId: UUID, targetProjectId: UUID): Promise<CommandEntity> {
    this.logger.info(`Copying command ${commandId} to project ${targetProjectId}`);

    const source = await this.commandRepository.findCommandById(sourceProjectId, commandId);

    const copy = await this.commandRepository.createCommand({
      projectId: targetProjectId,
      name: source.name,
      description: source.description,
      inputTemplate: source.inputTemplate,
    });

    this.logger.info(`Command ${commandId} copied to project ${targetProjectId} as ${copy.id}`);

    return copy;
  }
}
