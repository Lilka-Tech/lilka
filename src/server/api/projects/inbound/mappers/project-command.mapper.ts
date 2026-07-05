import type { CreateProjectCommand, SyncProjectCommand } from '../../domain/dtos/project.commands';
import type { CreateProjectInput, SyncProjectInput } from '../dtos/project.dto';

export function toCreateProjectCommand(input: CreateProjectInput): CreateProjectCommand {
  return {
    name: input.name,
    icon: input.icon,
      image: input.image,
    description: input.description,
    visibility: input.visibility,
    snapshot: input.snapshot,
  };
}

export function toSyncProjectCommand(input: SyncProjectInput): SyncProjectCommand {
  return {
    id: input.id,
    version: input.version,
    snapshot: input.snapshot,
  };
}
