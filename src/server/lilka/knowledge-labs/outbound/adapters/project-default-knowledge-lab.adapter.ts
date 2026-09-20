import { Injectable } from '@nestjs/common';
import { ProjectDefaultKnowledgeLabContract } from '@/server/lilka/projects/domain/contracts/project-default-knowledge-lab.contract';
import type { UUID } from '@/server/shared/types/uuid';
import { EnsureProjectDefaultKnowledgeLabService } from '../../domain/services/ensure-project-default-knowledge-lab.service';

/**
 * Binds the projects domain hook to the concrete default-lab guarantee so a newly created project
 * immediately owns its default Knowledge Lab for ingesting its own memories, chronicles and
 * conversations.
 */
@Injectable()
export class ProjectDefaultKnowledgeLabAdapter extends ProjectDefaultKnowledgeLabContract {
  constructor(private readonly ensureDefaultLab: EnsureProjectDefaultKnowledgeLabService) {
    super();
  }

  async ensureForProject(projectId: string): Promise<void> {
    await this.ensureDefaultLab.ensureForProject(projectId as UUID);
  }
}
