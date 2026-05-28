import { BadRequestException, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';

import { type CreateProjectInput, ProjectDto } from '../dtos/project.dto';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

export type { CreateProjectInput };

@Injectable()
export class CreateProjectUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
  ) {
    this.logger.setContext(CreateProjectUseCase.name);
  }

  async execute(data: CreateProjectInput): Promise<Result<ProjectEntity>> {
    this.logger.info(`input=${JSON.stringify({ name: data.name })}`);
    const result = await ResultHelper.execute(async () => {
      const parseResult = ProjectDto.CreateInput.safeParse(data);
      if (!parseResult.success) {
        throw new BadRequestException(parseResult.error.message);
      }

      return this.projectRepository.create({
        name: parseResult.data.name,
        emoji: parseResult.data.emoji ?? null,
        description: parseResult.data.description ?? null,
      });
    });
    this.logger.info('completed');
    return result;
  }
}
