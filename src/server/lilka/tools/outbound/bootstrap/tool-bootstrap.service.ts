import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { LilkaToolsOrchestrator } from '../tools/lilka-orchestrator';
import { ToolGroupsSeed } from './tool-groups.seed';
import { ToolMetadataSyncSeed } from './tool-metadata-sync.seed';
import { ToolPermissionAuditSeed } from './tool-permission-audit.seed';
import { VideoEditorToolsPermissionsSeed } from './video-editor-tools-permissions.seed';
import { WorkspaceToolsPermissionsSeed } from './workspace-tools-permissions.seed';

@Injectable()
export class ToolBootstrapService implements OnApplicationBootstrap {
  constructor(
    private readonly toolGroupsSeed: ToolGroupsSeed,
    private readonly lilkaToolsOrchestrator: LilkaToolsOrchestrator,
    private readonly toolMetadataSyncSeed: ToolMetadataSyncSeed,
    private readonly workspaceToolsPermissionsSeed: WorkspaceToolsPermissionsSeed,
    private readonly videoEditorToolsPermissionsSeed: VideoEditorToolsPermissionsSeed,
    private readonly toolPermissionAudit: ToolPermissionAuditSeed,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.toolGroupsSeed.seedGroups();
    this.lilkaToolsOrchestrator.registerAll();
    await this.toolMetadataSyncSeed.sync();
    await this.workspaceToolsPermissionsSeed.seedPermissions();
    await this.videoEditorToolsPermissionsSeed.seedPermissions();
    await this.toolPermissionAudit.audit();
  }
}
