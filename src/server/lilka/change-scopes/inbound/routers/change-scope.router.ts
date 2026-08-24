import { Input, Mutation, Options, type ProcedureOptions, Query, Router, Subscription } from 'nestjs-trpc';
import { ChangeScopeService } from '../../domain/services/change-scope.service';
import { ChangeScopeEventService } from '../../domain/services/change-scope-event.service';
import { ProjectChangeIndexService } from '../../domain/services/project-change-index.service';
import { ProjectPathDiffService } from '../../domain/services/project-path-diff.service';
import {
  type ChangeScopeActionInput,
  ChangeScopeActionSchema,
  type AdoptWorkspaceFileVersionInput,
  AdoptWorkspaceFileVersionSchema,
  type ReadScopeWorkspaceFileInput,
  ReadScopeWorkspaceFileSchema,
  ScopeWorkspaceFileContentSchema,
  type WriteScopeWorkspaceFileInput,
  WriteScopeWorkspaceFileSchema,
  WriteScopeWorkspaceFileResponseSchema,
  ChangeScopeDiffResponseSchema,
  ProjectChangeIndexResponseSchema,
  type QueryChangeScopeDiffInput,
  QueryChangeScopeDiffSchema,
  type QueryOwnerChangeScopeInput,
  QueryOwnerChangeScopeSchema,
  OwnerChangeScopeResponseSchema,
  type QueryProjectPathDiffInput,
  QueryProjectPathDiffSchema,
  ProjectPathDiffResponseSchema,
  ProjectRepositoryFileContentSchema,
  type WriteProjectRepositoryFileInput,
  WriteProjectRepositoryFileSchema,
  WriteProjectRepositoryFileResponseSchema,
  ProjectRepositoryFileContentSchema,
  WriteProjectRepositoryFileSchema,
  WriteProjectRepositoryFileResponseSchema,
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
    private readonly pathDiff: ProjectPathDiffService,
    private readonly events: ChangeScopeEventService,
    private readonly scopes: ChangeScopeService,
  ) {}

  @Query({ input: QueryProjectChangeIndexSchema, output: ProjectChangeIndexResponseSchema })
  async queryProjectChangeIndex(@Input() input: QueryProjectChangeIndexInput) {
    return this.index.query(input.projectId);
  }

  @Query({ input: QueryOwnerChangeScopeSchema, output: OwnerChangeScopeResponseSchema })
  async queryOwnerChangeScope(@Input() input: QueryOwnerChangeScopeInput) {
    return this.index.queryOwnerScope(input.projectId, {
      conversationId: input.conversationId ?? null,
      taskId: input.taskId ?? null,
    });
  }

  @Query({ input: QueryChangeScopeDiffSchema, output: ChangeScopeDiffResponseSchema })
  async queryChangeScopeDiff(@Input() input: QueryChangeScopeDiffInput) {
    return this.index.queryScopeDiff(input.scopeId);
  }

  @Query({ input: QueryProjectPathDiffSchema, output: ProjectPathDiffResponseSchema })
  async queryProjectPathDiff(@Input() input: QueryProjectPathDiffInput) {
    return this.pathDiff.query(input);
  }

  @Query({ input: QueryProjectPathDiffSchema, output: ProjectRepositoryFileContentSchema })
  async readProjectRepositoryFile(@Input() input: QueryProjectPathDiffInput) {
    return this.pathDiff.readRepositoryFile(input);
  }

  @Mutation({ input: WriteProjectRepositoryFileSchema, output: WriteProjectRepositoryFileResponseSchema })
  async writeProjectRepositoryFile(@Input() input: WriteProjectRepositoryFileInput) {
    return this.pathDiff.writeRepositoryFile(input);
  }

  @Query({ input: ReadScopeWorkspaceFileSchema, output: ScopeWorkspaceFileContentSchema })
  async readScopeWorkspaceFile(@Input() input: ReadScopeWorkspaceFileInput) {
    return this.scopes.readScopeWorkspaceFile(input);
  }

  @Mutation({ input: WriteScopeWorkspaceFileSchema, output: WriteScopeWorkspaceFileResponseSchema })
  async writeScopeWorkspaceFile(@Input() input: WriteScopeWorkspaceFileInput) {
    const scope = await this.scopes.writeScopeWorkspaceFile(input);
    return { scopeId: scope.id, changeVersion: scope.changeVersion };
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

  @Mutation({ input: AdoptWorkspaceFileVersionSchema })
  adoptWorkspaceFileVersion(@Input() input: AdoptWorkspaceFileVersionInput) {
    return this.scopes.adoptWorkspaceFileVersion(input);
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
