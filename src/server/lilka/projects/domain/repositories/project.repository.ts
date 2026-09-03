import { ProjectEntity } from '../entities/project.entity';

export abstract class ProjectRepository {
  abstract findAll(): Promise<ProjectEntity[]>;
  abstract findById(id: string): Promise<ProjectEntity | null>;
  abstract findByHarnessRepositoryPath(path: string): Promise<ProjectEntity | null>;
  abstract create(data: Partial<ProjectEntity>): Promise<ProjectEntity>;
  abstract update(id: string, data: Partial<ProjectEntity>): Promise<void>;
  abstract markPendingSyncPush(id: string): Promise<void>;
  abstract clearPendingSyncPush(id: string): Promise<void>;
  abstract delete(id: string): Promise<void>;
  abstract clearAllEmojis(): Promise<void>;
}
