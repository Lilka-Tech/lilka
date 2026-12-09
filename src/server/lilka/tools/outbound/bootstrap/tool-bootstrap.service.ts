import { Injectable } from '@nestjs/common';
import { DotAgentsToolLoaderService } from '../../application/services/dotagents-tool-loader.service';
import { DotAgentsScriptToolsSeed } from '../../outbound/seed/dotagents-script-tools.seed';
import { LilkaToolsOrchestrator } from '../tools/lilka-orchestrator';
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
  ) {}

  async runBootstrap(): Promise<void> {
    await this.toolGroupsSeed.seedGroups();
    this.lilkaToolsOrchestrator.registerAll();
    // DotAgents script tools are the portable source of truth: publish the
    // seeded files, then register them before the SQLite metadata sync.
    await this.dotAgentsScriptToolsSeed.runBootstrap();
    await this.dotAgentsToolLoader.loadUserScriptTools();
    await this.toolMetadataSyncSeed.sync();
    await this.workspaceToolsPermissionsSeed.seedPermissions();
  }
}
