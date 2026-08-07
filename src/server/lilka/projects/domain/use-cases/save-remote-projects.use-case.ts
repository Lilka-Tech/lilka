import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

export type SaveRemoteProjectInput = {
  id: string;
  name: string;
  emoji: string | null;
  description: string | null;
  visibility: ProjectVisibility;
  ownerId: string;
  inviteCode?: string | null;
  version: number;
};

@Injectable()
export class SaveRemoteProjectsUseCase {
  constructor(
    @InjectPinoLogger(SaveRemoteProjectsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
  ) {}

  async execute(remotes: SaveRemoteProjectInput[]): Promise<ProjectEntity[]> {
    this.logger.info(`Saving ${remotes.length} remote projects locally`);

    const locals = await this.projectRepository.findAll();
    const localByRemoteId = new Map(locals.filter((project) => project.remoteId).map((project) => [project.remoteId, project]));

    for (const remote of remotes) {
      const payload = {
        name: remote.name,
        emoji: remote.emoji,
        description: remote.description,
        visibility: remote.visibility,
        ownerId: remote.ownerId,
        remoteVersion: remote.version,
      };
      const existing = localByRemoteId.get(remote.id);

      if (existing) {
        await this.projectRepository.update(existing.id, payload);
        continue;
      }

      await this.projectRepository.create({
        ...payload,
        inviteCode: remote.inviteCode ?? null,
        remoteId: remote.id,
      });
    }

    return this.projectRepository.findAll();
  }
}
