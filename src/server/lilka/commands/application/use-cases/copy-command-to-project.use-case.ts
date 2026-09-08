import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { CommandRepository } from '@/server/lilka/commands/domain/repositories/command.repository';
import { CreateCommandUseCase } from '@/server/lilka/commands/domain/use-cases/create-command.use-case';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { resolveUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import type { UUID } from '@/server/shared/types/uuid';

@Injectable()
export class CopyCommandToProjectUseCase {
  constructor(
    @InjectPinoLogger(CopyCommandToProjectUseCase.name)
    private readonly logger: PinoLogger,
    private readonly commandRepository: CommandRepository,
    private readonly createCommandUseCase: CreateCommandUseCase,
    @Optional() private readonly projectRepository?: ProjectRepository,
  ) {}

  async execute(sourceProjectId: UUID, commandId: UUID, targetProjectId: UUID): Promise<CommandEntity> {
    this.logger.info(`Copying command ${commandId} to project ${targetProjectId}`);

    const source = await this.commandRepository.findCommandById(sourceProjectId, commandId);
    const targetCommands = await this.commandRepository.findAllCommands(targetProjectId);
    const targetProject = await this.projectRepository?.findById(targetProjectId);
    const uniqueName = resolveUniqueResourceName(source.name, targetCommands, { projectName: targetProject?.name });

    const copy = await this.createCommandUseCase.execute({
      projectId: targetProjectId,
      name: uniqueName,
      description: source.description,
      inputTemplate: source.inputTemplate,
    });

    this.logger.info(`Command ${commandId} copied to project ${targetProjectId} as ${copy.id}`);

    return copy;
  }
}
