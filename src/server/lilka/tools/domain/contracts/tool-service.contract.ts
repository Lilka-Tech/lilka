import type { Result } from '@/server/shared/helpers/result.helper';
import type { ToolEntity } from '../entities/tool.entity';

export abstract class ToolServiceContract {
  abstract findAll(): Promise<Result<ToolEntity[]>>;
  abstract findById(id: string): Promise<Result<ToolEntity>>;
  abstract findByGroup(groupId: string): Promise<Result<ToolEntity[]>>;
  abstract create(data: Partial<ToolEntity>): Promise<Result<ToolEntity>>;
  abstract update(id: string, data: Partial<ToolEntity>): Promise<Result<ToolEntity>>;
  abstract delete(id: string): Promise<Result<void>>;
}
