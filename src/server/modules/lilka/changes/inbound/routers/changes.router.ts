import { Input, Query, Router } from 'nestjs-trpc';
import { EntityChangeTrackerService } from '../../domain/services/entity-change-tracker.service';
import { QueryEntityChangesInput, QueryEntityChangesOutput } from '../dtos/changes.dtos';

@Router()
export class ChangesRouter {
  constructor(private readonly tracker: EntityChangeTrackerService) {}

  @Query({
    input: QueryEntityChangesInput,
    output: QueryEntityChangesOutput,
  })
  getEntityChanges(@Input() since: number): Record<string, number> {
    return this.tracker.getChanges(since);
  }
}
