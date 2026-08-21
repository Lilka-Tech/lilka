import { Input, Mutation, Options, type ProcedureOptions, Query, Router, Subscription } from 'nestjs-trpc';
import { ChangeScopeService } from '../../domain/services/change-scope.service';
import { ChangeScopeEventService } from '../../domain/services/change-scope-event.service';
import { ProjectChangeIndexService } from '../../domain/services/project-change-index.service';
import {
  type ChangeScopeActionInput,
  ChangeScopeActionSchema,
  ChangeScopeDiffResponseSchema,
  ProjectChangeIndexResponseSchema,
  type QueryChangeScopeDiffInput,
  QueryChangeScopeDiffSchema,
  type QueryProjectChangeIndexInput,
  QueryProjectChangeIndexSchema,
  type SetChangeScopePendingFeedbackInput,
  SetChangeScopePendingFeedbackSchema,
  type SubscribeProjectChangesInput,
  SubscribeProjectChangesSchema,
} from '../dtos/change-scope.dto';

@Router()
export class ChangeScopeRouter {
  constructor(
    private readonly index: ProjectChangeIndexService,
    private readonly events: ChangeScopeEventService,
    private readonly scopes: ChangeScopeService,
  ) {}

  @Query({ input: QueryProjectChangeIndexSchema, output: ProjectChangeIndexResponseSchema })
  queryProjectChangeIndex(@Input() input: QueryProjectChangeIndexInput) {
    return this.index.query(input.projectId);
  }

  @Query({ input: QueryChangeScopeDiffSchema, output: ChangeScopeDiffResponseSchema })
  queryChangeScopeDiff(@Input() input: QueryChangeScopeDiffInput) {
    return this.index.queryScopeDiff(input.scopeId);
  }

  @Mutation({ input: SetChangeScopePendingFeedbackSchema })
  setPendingFeedback(@Input() input: SetChangeScopePendingFeedbackInput) {
    return this.scopes.setPendingFeedback(input.scopeId, input.pending);
  }

  @Mutation({ input: ChangeScopeActionSchema })
  deferIntegration(@Input() input: ChangeScopeActionInput) {
    return this.scopes.deferIntegration(input.scopeId);
  }

  @Mutation({ input: ChangeScopeActionSchema })
  integrateNow(@Input() input: ChangeScopeActionInput) {
    return this.scopes.integrateNow(input.scopeId);
  }

  @Subscription({ input: SubscribeProjectChangesSchema })
  async *subscribeProjectChanges(@Input() input: SubscribeProjectChangesInput, @Options() options: ProcedureOptions) {
    for await (const event of this.events.subscribe(input.projectId, input.fromSequence ?? 0, options.signal)) {
      yield {
        id: event.id,
        projectId: event.projectId,
        scopeId: event.scopeId,
        sequence: event.sequence,
        type: event.type,
        payload: event.payload ?? null,
        occurredAt: event.occurredAt,
      };
    }
  }
}
