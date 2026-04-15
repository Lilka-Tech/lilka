import type { Result } from '@/server/shared/helpers/result.helper';
import type { CommandEntity } from '../entities/command.entity';

export abstract class CommandServiceContract {
  abstract findAll(): Promise<Result<CommandEntity[]>>;
  abstract findById(id: string): Promise<Result<CommandEntity>>;
  abstract findByAgentId(agentId: string): Promise<Result<CommandEntity[]>>;
  abstract create(data: Partial<CommandEntity>): Promise<Result<CommandEntity>>;
  abstract update(id: string, data: Partial<CommandEntity>): Promise<Result<CommandEntity>>;
  abstract delete(id: string): Promise<Result<void>>;
}
