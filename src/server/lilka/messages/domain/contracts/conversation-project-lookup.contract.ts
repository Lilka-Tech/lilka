import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';

export abstract class ConversationProjectLookupContract {
  abstract findById(id: string): Promise<ProjectEntity | null>;
}
