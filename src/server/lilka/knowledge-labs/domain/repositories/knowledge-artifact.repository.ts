import type { DeepPartial } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import type { KnowledgeArtifactEntity } from '../entities/knowledge-artifact.entity';

export abstract class KnowledgeArtifactRepository {
  abstract findByLabId(labId: UUID): Promise<KnowledgeArtifactEntity[]>;
  abstract findById(id: UUID): Promise<KnowledgeArtifactEntity>;
  abstract create(data: DeepPartial<KnowledgeArtifactEntity>): Promise<KnowledgeArtifactEntity>;
  abstract update(id: UUID, data: DeepPartial<KnowledgeArtifactEntity>): Promise<KnowledgeArtifactEntity>;
  abstract delete(id: UUID): Promise<void>;
}
