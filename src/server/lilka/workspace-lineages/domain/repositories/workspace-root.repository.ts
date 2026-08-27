import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { WorkspaceRootEntity } from '../entities/workspace-root.entity';
import { WorkspaceRootStatus } from '../enums/workspace-lineage.enum';

@Injectable()
export class WorkspaceRootRepository {
  constructor(@InjectRepository(WorkspaceRootEntity) private readonly repository: Repository<WorkspaceRootEntity>) {}

  create(input: Partial<WorkspaceRootEntity>): Promise<WorkspaceRootEntity> {
    return this.repository.save(this.repository.create(input));
  }

  findById(id: string): Promise<WorkspaceRootEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  findAll(): Promise<WorkspaceRootEntity[]> {
    return this.repository.find({ order: { createdAt: 'ASC' } });
  }

  findByGitBranch(gitCommonDir: string, branch: string): Promise<WorkspaceRootEntity | null> {
    return this.repository.findOne({ where: { gitCommonDir, branch } });
  }

  findByProject(projectId: string, repositoryId?: string): Promise<WorkspaceRootEntity[]> {
    return this.repository.find({
      where: repositoryId ? { projectId, repositoryId, status: Not(WorkspaceRootStatus.CLOSED) } : { projectId, status: Not(WorkspaceRootStatus.CLOSED) },
      order: { createdAt: 'ASC' },
    });
  }

  async update(id: string, input: Partial<WorkspaceRootEntity>): Promise<WorkspaceRootEntity | null> {
    await this.repository.update(id, input);
    return this.findById(id);
  }
}
