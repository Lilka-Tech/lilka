// nestjs-doctor-ignore-file performance/no-unused-providers
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { GoalFileService } from '../services/goal-file.service';
import type { GoalDocument, GoalStatus } from '../types/goal.types';

@Injectable()
export class ListGoalsUseCase {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly goals: GoalFileService,
  ) {}

  async execute(projectId: string, status?: GoalStatus): Promise<GoalDocument[]> {
    const project = await this.projects.findById(projectId);
    if (!project) throw new NotFoundException('GOAL_PROJECT_NOT_FOUND');
    if (!project.harnessSharingEnabled || project.harnessAdoptionStatus !== 'adopted') {
      throw new BadRequestException('GOAL_REQUIRES_HARNESS_SHARING');
    }
    return this.goals.list(project, status);
  }
}
