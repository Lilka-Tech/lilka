import { Injectable, Optional } from '@nestjs/common';
import { DotAgentsToolLoaderService } from '../../application/services/dotagents-tool-loader.service';
import { ProjectPermissionsSeederRegistry } from '../../application/services/project-permissions-seeder-registry.service';
import { DotAgentsScriptToolsSeed } from '../../outbound/seed/dotagents-script-tools.seed';
import { LilkaToolsOrchestrator } from '../tools/lilka-orchestrator';
import { DefaultLinesSeed } from './default-lines.seed';
import { ToolGroupsSeed } from './tool-groups.seed';
import { ToolMetadataSyncSeed } from './tool-metadata-sync.seed';
import { WorkspaceToolsPermissionsSeed } from './workspace-tools-permissions.seed';

@Injectable()
export class ToolBootstrapService {
  constructor(
    private readonly toolGroupsSeed: ToolGroupsSeed,
    private readonly lilkaToolsOrchestrator: LilkaToolsOrchestrator,
    private readonly dotAgentsScriptToolsSeed: DotAgentsScriptToolsSeed,
    private readonly dotAgentsToolLoader: DotAgentsToolLoaderService,
    private readonly toolMetadataSyncSeed: ToolMetadataSyncSeed,
    private readonly workspaceToolsPermissionsSeed: WorkspaceToolsPermissionsSeed,
    @Optional() private readonly projectPermissionsSeederRegistry?: ProjectPermissionsSeederRegistry,
    @Optional() private readonly defaultLinesSeed?: DefaultLinesSeed,
  ) {
    if (typeof this.workspaceToolsPermissionsSeed?.seedPermissionsForProject === 'function') {
      this.projectPermissionsSeederRegistry?.register({
        seedForProject: (projectId: string) => this.workspaceToolsPermissionsSeed.seedPermissionsForProject(projectId),
      });
    }
  }

  async runBootstrap(): Promise<void> {
    await this.toolGroupsSeed.seedGroups();
    this.lilkaToolsOrchestrator.registerAll();
    // DotAgents script tools are the portable source of truth: publish the
    // seeded files, then register them before the SQLite metadata sync.
    await this.dotAgentsScriptToolsSeed.runBootstrap();
    await this.dotAgentsToolLoader.loadUserScriptTools();
    await this.toolMetadataSyncSeed.sync();
    await this.workspaceToolsPermissionsSeed.seedPermissions();
    await this.defaultLinesSeed?.runBootstrap();
  }
}
