import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { NativePluginService } from '@/server/lilka/plugins/application/services/native-plugin.service';
import { GitPluginImportService } from '../domain/services/git-plugin-import.service';
import {
  ActivatePluginVersionInputSchema,
  AgentPluginBindingResponseSchema,
  AgentPluginBindingsInputSchema,
  BindPluginComponentInputSchema,
  DeletePluginSecretInputSchema,
  GitPluginInspectionResponseSchema,
  ImportPluginFromGitInputSchema,
  ImportPluginInputSchema,
  InspectPluginFromGitInputSchema,
  InspectPluginInputSchema,
  PluginBindingResponseSchema,
  PluginIdInputSchema,
  PluginInspectionResponseSchema,
  PluginListResponseSchema,
  PluginResponseSchema,
  PluginSecretStatusSchema,
  PluginVersionDiffSchema,
  PluginVersionResponseSchema,
  RollbackPluginInputSchema,
  SetPluginSecretInputSchema,
  SetPluginTrustInputSchema,
  UnbindPluginComponentInputSchema,
} from './plugin.dto';

@Router()
export class PluginRouter {
  constructor(
    private readonly service: NativePluginService,
    private readonly gitPlugins: GitPluginImportService,
  ) {}

  @Query({ output: PluginListResponseSchema })
  listPlugins() {
    return this.service.list();
  }

  @Mutation({ input: InspectPluginInputSchema, output: PluginInspectionResponseSchema })
  inspectPlugin(@Input() input: z.infer<typeof InspectPluginInputSchema>) {
    return this.service.inspect(input.sourcePath, input.format);
  }

  @Mutation({ input: ImportPluginInputSchema, output: PluginResponseSchema })
  importPlugin(@Input() input: z.infer<typeof ImportPluginInputSchema>) {
    return this.service.import(input.sourcePath, input.scope, input.projectId, input.format);
  }

  @Mutation({ input: InspectPluginFromGitInputSchema, output: GitPluginInspectionResponseSchema })
  inspectPluginFromGit(@Input() input: z.infer<typeof InspectPluginFromGitInputSchema>) {
    return this.gitPlugins.inspectFromGit(input);
  }

  @Mutation({ input: ImportPluginFromGitInputSchema, output: PluginResponseSchema })
  importPluginFromGit(@Input() input: z.infer<typeof ImportPluginFromGitInputSchema>) {
    return this.gitPlugins.importFromGit(input);
  }

  @Mutation({ input: SetPluginTrustInputSchema, output: PluginResponseSchema })
  setPluginTrust(@Input() input: z.infer<typeof SetPluginTrustInputSchema>) {
    return this.service.setTrust(input.pluginId, input.trusted);
  }

  @Mutation({ input: SetPluginSecretInputSchema, output: PluginSecretStatusSchema })
  setPluginSecret(@Input() input: z.infer<typeof SetPluginSecretInputSchema>) {
    return this.service.setSecret(input.pluginId, input.name, input.value);
  }

  @Mutation({ input: DeletePluginSecretInputSchema, output: z.object({ success: z.boolean() }) })
  deletePluginSecret(@Input() input: z.infer<typeof DeletePluginSecretInputSchema>) {
    return this.service.deleteSecret(input.pluginId, input.name);
  }

  @Query({ input: PluginIdInputSchema, output: z.array(PluginVersionResponseSchema) })
  listPluginVersions(@Input() input: z.infer<typeof PluginIdInputSchema>) {
    return this.service.listVersions(input.pluginId);
  }

  @Query({ input: ActivatePluginVersionInputSchema, output: PluginVersionDiffSchema })
  diffPluginVersion(@Input() input: z.infer<typeof ActivatePluginVersionInputSchema>) {
    return this.service.diffVersion(input.pluginId, input.versionId);
  }

  @Mutation({ input: ActivatePluginVersionInputSchema, output: PluginResponseSchema })
  activatePluginVersion(@Input() input: z.infer<typeof ActivatePluginVersionInputSchema>) {
    return this.service.activateVersion(input.pluginId, input.versionId);
  }

  @Mutation({ input: RollbackPluginInputSchema, output: PluginResponseSchema })
  rollbackPlugin(@Input() input: z.infer<typeof RollbackPluginInputSchema>) {
    return this.service.rollback(input.pluginId, input.versionId);
  }

  @Mutation({ input: BindPluginComponentInputSchema, output: PluginBindingResponseSchema })
  bindPluginComponent(@Input() input: z.infer<typeof BindPluginComponentInputSchema>) {
    return this.service.bind(input.componentId, input.agentId);
  }

  @Query({ input: AgentPluginBindingsInputSchema, output: z.array(AgentPluginBindingResponseSchema) })
  listAgentPluginBindings(@Input() input: z.infer<typeof AgentPluginBindingsInputSchema>) {
    return this.service.listAgentBindings(input.agentId);
  }

  @Mutation({ input: UnbindPluginComponentInputSchema, output: z.object({ success: z.boolean() }) })
  unbindPluginComponent(@Input() input: z.infer<typeof UnbindPluginComponentInputSchema>) {
    return this.service.unbind(input.componentId, input.agentId);
  }

  @Mutation({ input: PluginIdInputSchema, output: z.object({ success: z.boolean() }) })
  removePlugin(@Input() input: z.infer<typeof PluginIdInputSchema>) {
    return this.service.remove(input.pluginId);
  }
}
