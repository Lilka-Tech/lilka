import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { TigGitContextService } from '../../domain/services/tig-git-context.service';
import { TigGitGatewayService } from '../../domain/services/tig-git-gateway.service';
import { TigReadinessService } from '../../domain/services/tig-readiness.service';
import { TigRootService } from '../../domain/services/tig-root.service';
import {
  CreateRootInput,
  ProjectIdInput,
  RenameRootInput,
  RootIdInput,
  RunScopeGitActionInput,
  SetActiveRootInput,
  SetRootGitBaseInput,
  SwitchScopeGitBaseInput,
  SwitchScopeGitBaseResponse,
  TigGitContextInput,
  TigGitContextSchema,
  TigReadinessSchema,
  TigRootSchema,
  TigRootStatusSchema,
  TigScopeSchema,
} from '../dtos/tig.dto';

@Router({ alias: 'tigRouter' })
export class TigRouter {
  constructor(
    private readonly roots: TigRootService,
    private readonly readiness: TigReadinessService,
    private readonly gitContext: TigGitContextService,
    private readonly gitGateway: TigGitGatewayService,
  ) {}
  @Query({ output: TigReadinessSchema })
  getReadiness() {
    return this.readiness.inspect();
  }
  @Query({ input: ProjectIdInput, output: z.array(TigRootSchema) })
  listRoots(@Input() input: z.infer<typeof ProjectIdInput>) {
    return this.roots.list(input.projectId, input.includeArchived);
  }
  @Query({ input: ProjectIdInput, output: TigRootSchema })
  getActiveRoot(@Input() input: z.infer<typeof ProjectIdInput>) {
    return this.roots.getActiveRoot(input.projectId);
  }
  @Mutation({ input: SetActiveRootInput, output: TigRootSchema })
  setActiveRoot(@Input() input: z.infer<typeof SetActiveRootInput>) {
    return this.roots.setActiveRoot(input.projectId, input.rootId);
  }
  @Mutation({ input: CreateRootInput, output: TigRootSchema })
  createRoot(@Input() input: z.infer<typeof CreateRootInput>) {
    return this.roots.create(input.projectId, input.name, input.sourceRootId);
  }
  @Mutation({ input: RenameRootInput, output: TigRootSchema })
  renameRoot(@Input() input: z.infer<typeof RenameRootInput>) {
    return this.roots.rename(input.id, input.name);
  }
  @Mutation({ input: RootIdInput, output: TigRootSchema })
  archiveRoot(@Input() input: z.infer<typeof RootIdInput>) {
    return this.roots.archive(input.id);
  }
  @Query({ input: RootIdInput, output: TigRootStatusSchema })
  getRootStatus(@Input() input: z.infer<typeof RootIdInput>) {
    return this.roots.status(input.id);
  }
  @Query({ input: RootIdInput, output: TigScopeSchema })
  getScope(@Input() input: z.infer<typeof RootIdInput>) {
    return this.roots.getScope(input.id);
  }
  @Mutation({ input: RootIdInput, output: TigRootSchema })
  retryIntegration(@Input() input: z.infer<typeof RootIdInput>) {
    return this.roots.retryIntegration(input.id);
  }
  @Query({ input: TigGitContextInput, output: TigGitContextSchema })
  getGitContext(@Input() input: z.infer<typeof TigGitContextInput>) {
    return this.gitContext.query(input);
  }
  @Mutation({ input: SwitchScopeGitBaseInput, output: SwitchScopeGitBaseResponse })
  async switchScopeGitBase(@Input() input: z.infer<typeof SwitchScopeGitBaseInput>) {
    await this.gitGateway.switchScopeBase(input);
    return { success: true as const };
  }
  @Mutation({ input: SetRootGitBaseInput, output: SwitchScopeGitBaseResponse })
  async setRootGitBase(@Input() input: z.infer<typeof SetRootGitBaseInput>) {
    await this.roots.setGitBase(input.rootId, input.repositoryId, input.branch);
    return { success: true as const };
  }
  @Mutation({ input: RunScopeGitActionInput, output: SwitchScopeGitBaseResponse })
  async runScopeGitAction(@Input() input: z.infer<typeof RunScopeGitActionInput>) {
    await this.gitGateway.runUiAction(input);
    return { success: true as const };
  }
}
