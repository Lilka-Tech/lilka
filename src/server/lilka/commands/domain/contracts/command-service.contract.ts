import { CommandEntity } from '../entities/command.entity';

export abstract class CommandServiceContract {
  abstract findByAgentId(agentId: string): Promise<CommandEntity[]>;
}
