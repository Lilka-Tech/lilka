import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { TigRootService } from '../../domain/services/tig-root.service';
import { TigReadinessService } from '../../domain/services/tig-readiness.service';
import { CreateRootInput, ProjectIdInput, RenameRootInput, RootIdInput, SetActiveRootInput, TigReadinessSchema, TigRootSchema, TigRootStatusSchema, TigScopeSchema } from '../dtos/tig.dto';

@Router({ alias: 'tigRouter' })
export class TigRouter {
  constructor(private readonly roots: TigRootService, private readonly readiness: TigReadinessService) {}
  @Query({ output: TigReadinessSchema })
  getReadiness() { return this.readiness.inspect(); }
  @Query({ input: ProjectIdInput, output: z.array(TigRootSchema) })
  listRoots(@Input() input: z.infer<typeof ProjectIdInput>) { return this.roots.list(input.projectId, input.includeArchived); }
  @Query({ input: ProjectIdInput, output: TigRootSchema })
  getActiveRoot(@Input() input: z.infer<typeof ProjectIdInput>) { return this.roots.getActiveRoot(input.projectId); }
  @Mutation({ input: SetActiveRootInput, output: TigRootSchema })
  setActiveRoot(@Input() input: z.infer<typeof SetActiveRootInput>) { return this.roots.setActiveRoot(input.projectId, input.rootId); }
  @Mutation({ input: CreateRootInput, output: TigRootSchema })
  createRoot(@Input() input: z.infer<typeof CreateRootInput>) { return this.roots.create(input.projectId, input.name, input.sourceRootId); }
  @Mutation({ input: RenameRootInput, output: TigRootSchema })
  renameRoot(@Input() input: z.infer<typeof RenameRootInput>) { return this.roots.rename(input.id, input.name); }
  @Mutation({ input: RootIdInput, output: TigRootSchema })
  archiveRoot(@Input() input: z.infer<typeof RootIdInput>) { return this.roots.archive(input.id); }
  @Query({ input: RootIdInput, output: TigRootStatusSchema })
  getRootStatus(@Input() input: z.infer<typeof RootIdInput>) { return this.roots.status(input.id); }
  @Query({ input: RootIdInput, output: TigScopeSchema })
  getScope(@Input() input: z.infer<typeof RootIdInput>) { return this.roots.getScope(input.id); }
  @Mutation({ input: RootIdInput, output: TigRootSchema })
  retryIntegration(@Input() input: z.infer<typeof RootIdInput>) { return this.roots.retryIntegration(input.id); }
}
