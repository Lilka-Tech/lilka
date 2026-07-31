import { DeepPartial } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { McpEntity } from '../entities/mcp.entity';

export abstract class McpRepository {
  abstract findAll(): Promise<McpEntity[]>;
  abstract findByIds(ids: UUID[]): Promise<McpEntity[]>;
  abstract findByOriginProjectId(projectId: UUID): Promise<McpEntity[]>;
  abstract findProjectShadow(projectId: UUID, capabilityId: string): Promise<McpEntity | null>;
  abstract findById(id: UUID): Promise<McpEntity>;
  abstract create(data: DeepPartial<McpEntity>): Promise<McpEntity>;
  abstract update(id: UUID, data: DeepPartial<McpEntity>): Promise<McpEntity>;
  abstract delete(id: UUID): Promise<McpEntity>;
}
