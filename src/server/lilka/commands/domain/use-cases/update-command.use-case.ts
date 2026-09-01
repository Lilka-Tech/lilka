import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import { assertUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import type { CommandEntity } from '../entities/command.entity';
import { CommandRepository } from '../repositories/command.repository';

@Injectable()
export class UpdateCommandUseCase {
  constructor(
    @InjectPinoLogger(UpdateCommandUseCase.name)
    private readonly logger: PinoLogger,
    private readonly commandsRepository: CommandRepository,
  ) {}

  async execute(projectId: string, id: string, data: DeepPartial<CommandEntity>): Promise<CommandEntity> {
    this.logger.info(`Updating command with id ${id}`);
    let commandData = data;

    if (data.name) {
      assertUniqueResourceName('Command', data.name, await this.commandsRepository.findAllCommands(projectId), id);
      commandData = { ...data, name: data.name.trim() };
    }

    const command = await this.commandsRepository.updateCommand(projectId, id, commandData);

    this.logger.info(`Command with id ${id} updated`);

    return command;
  }
}
