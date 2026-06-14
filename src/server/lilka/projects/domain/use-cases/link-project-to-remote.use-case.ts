import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

export type LinkProjectToRemoteInput = {
  projectId: string;
  remoteId: string;
  remoteVersion?: number;
};

@Injectable()
export class LinkProjectToRemoteUseCase {
  constructor(
    @InjectPinoLogger(LinkProjectToRemoteUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
  ) {}

  async execute(input: LinkProjectToRemoteInput): Promise<ProjectEntity> {
    this.logger.info(`Linking project ${input.projectId} to remote ${input.remoteId}`);

    const project = await this.projectRepository.findById(input.projectId);
    if (!project) {
      throw new NotFoundException(`Project not found: ${input.projectId}`);
    }

    const locals = await this.projectRepository.findAll();
    const remoteAlreadyLinked = locals.find((item) => item.remoteId === input.remoteId && item.id !== input.projectId);
    if (remoteAlreadyLinked) {
      throw new ConflictException(`Remote project ${input.remoteId} is already linked to ${remoteAlreadyLinked.id}`);
    }

    await this.projectRepository.update(input.projectId, {
      remoteId: input.remoteId,
      remoteVersion: input.remoteVersion ?? project.remoteVersion,
      syncEnabled: true,
      pendingSyncPush: false,
    });

    const updated = await this.projectRepository.findById(input.projectId);
    if (!updated) {
      throw new NotFoundException(`Project not found after link: ${input.projectId}`);
    }
    return updated;
  }
}
