import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { EnsureDefaultProjectUseCase } from '@/server/lilka/projects/domain/use-cases/ensure-default-project.use-case';
import { QueryProjectsUseCase } from '@/server/lilka/projects/domain/use-cases/query-projects.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import { CommandRepository } from '../../domain/repositories/command.repository';
import { CreateCommandUseCase } from '../../domain/use-cases/create-command.use-case';
import { DEFAULT_COMMAND_DEFINITIONS } from './default-commands.data';

@Injectable()
export class DefaultCommandsSeed {
  constructor(
    @InjectPinoLogger(DefaultCommandsSeed.name)
    private readonly logger: PinoLogger,
    @Inject(forwardRef(() => EnsureDefaultProjectUseCase))
    private readonly ensureDefaultProjectUseCase: EnsureDefaultProjectUseCase,
    @Inject(forwardRef(() => QueryProjectsUseCase))
    private readonly queryProjectsUseCase: QueryProjectsUseCase,
    private readonly commandRepository: CommandRepository,
    private readonly createCommandUseCase: CreateCommandUseCase,
  ) {}

  async runBootstrap(): Promise<void> {
    const defaultProject = await this.ensureDefaultProjectUseCase.execute();
    const projects = await this.queryProjectsUseCase.execute();
    const projectIds = new Set<UUID>([defaultProject.id, ...projects.map((project) => project.id)]);

    for (const projectId of projectIds) {
      await this.ensureDefaultCommandsForProject(projectId);
    }
  }

  private async ensureDefaultCommandsForProject(projectId: UUID): Promise<void> {
    const existing = await this.commandRepository.findAllCommands(projectId);

    for (const definition of DEFAULT_COMMAND_DEFINITIONS) {
      const current = existing.find((command) => command.name.toLowerCase() === definition.name.toLowerCase());

      if (!current) {
        this.logger.info({ projectId, command: definition.name }, 'Seeding default command');
        await this.createCommandUseCase.execute({
          projectId,
          name: definition.name,
          description: definition.description,
          inputTemplate: definition.inputTemplate,
        });
        continue;
      }

      if (current.description === definition.description && current.inputTemplate === definition.inputTemplate) {
        continue;
      }

      this.logger.info({ projectId, command: definition.name, commandId: current.id }, 'Updating default command seed');
      await this.commandRepository.updateCommand(projectId, current.id, {
        description: definition.description,
        inputTemplate: definition.inputTemplate,
      });
    }
  }
}
