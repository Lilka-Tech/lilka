import { ForbiddenException, Injectable } from '@nestjs/common';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeLabRepository } from '../repositories/knowledge-lab.repository';

@Injectable()
export class KnowledgeAccessPolicyService {
  constructor(private readonly labs: KnowledgeLabRepository) {}

  async assertLabInProject(labId: UUID, projectId: UUID) {
    const lab = await this.labs.findById(labId);
    if (lab.projectId !== projectId) throw new ForbiddenException('Knowledge Lab does not belong to the active project');
    return lab;
  }
}
