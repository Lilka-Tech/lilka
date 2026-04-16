import type { Result } from '@/server/shared/types/result-helper.type';
import type { ToolEntity } from '../entities/tool.entity';

export abstract class ToolServiceContract {
  abstract findByGroup(groupId: string): Promise<Result<ToolEntity[]>>;
}
