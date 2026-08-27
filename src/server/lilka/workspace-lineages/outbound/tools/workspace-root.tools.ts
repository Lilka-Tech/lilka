import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@/server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { WorkspaceLineageService } from '../../domain/services/workspace-lineage.service';
import { WorkspaceRootService } from '../../domain/services/workspace-root.service';
import { WorkspaceRootIntegrationCoordinatorService } from '../../domain/services/workspace-root-integration-coordinator.service';
import { WorkspaceRootPromotionService } from '../../domain/services/workspace-root-promotion.service';

/** Discoverable Git intents. Agents never receive raw structural Git mutation. */
@Injectable()
export class WorkspaceRootTools implements OnApplicationBootstrap {
  constructor(
    private readonly registry: ToolRegistryAdapter,
    private readonly roots: WorkspaceRootService,
    private readonly promotions: WorkspaceRootPromotionService,
    private readonly coordinator: WorkspaceRootIntegrationCoordinatorService,
    private readonly lineages: WorkspaceLineageService,
  ) {}

  onApplicationBootstrap(): void {
    this.registry.register('list_workspace_roots', {
      name: 'list_workspace_roots',
      group: WORKSPACE_TOOL_GROUP,
      description: 'List Lilka-managed original worktrees and their synchronization/publication state.',
      parametersSchema: { type: 'object', properties: { projectId: { type: 'string' }, repositoryId: { type: 'string' } }, required: ['projectId'] },
      execute: ({ projectId, repositoryId }: { projectId: string; repositoryId?: string }) => this.roots.list(projectId, repositoryId),
    });
    this.registry.register('create_feature_root', {
      name: 'create_feature_root',
      group: WORKSPACE_TOOL_GROUP,
      description: 'Create a managed feature branch as a new original worktree derived from an existing root.',
      parametersSchema: {
        type: 'object',
        properties: { projectId: { type: 'string' }, repositoryId: { type: 'string' }, sourceRootId: { type: 'string' }, branch: { type: 'string' } },
        required: ['projectId', 'sourceRootId', 'branch'],
      },
      execute: (input: { projectId: string; repositoryId?: string; sourceRootId: string; branch: string }) => this.roots.createFeatureRoot(input),
    });
    this.registry.register('publish_workspace_root', {
      name: 'publish_workspace_root',
      group: WORKSPACE_TOOL_GROUP,
      description: 'Publish a synchronized root without force pushing.',
      parametersSchema: { type: 'object', properties: { rootId: { type: 'string' } }, required: ['rootId'] },
      execute: ({ rootId }: { rootId: string }) => this.roots.publish(rootId),
    });
    this.registry.register('promote_workspace_root', {
      name: 'promote_workspace_root',
      group: WORKSPACE_TOOL_GROUP,
      description: 'Promote a feature root into its source root through a technical temporary worktree.',
      parametersSchema: { type: 'object', properties: { rootId: { type: 'string' } }, required: ['rootId'] },
      execute: ({ rootId }: { rootId: string }) => this.promotions.promote(rootId),
    });
    this.registry.register('retry_workspace_conflict', {
      name: 'retry_workspace_conflict',
      group: WORKSPACE_TOOL_GROUP,
      description: 'Retry a worktree reconciliation after the user or agent resolved its files.',
      parametersSchema: { type: 'object', properties: { lineageId: { type: 'string' } }, required: ['lineageId'] },
      execute: async ({ lineageId }: { lineageId: string }) => {
        await this.coordinator.retryConflict(lineageId);
        return { success: true };
      },
    });
    this.registry.register('discard_workspace_scope', {
      name: 'discard_workspace_scope',
      group: WORKSPACE_TOOL_GROUP,
      description: 'Discard and close a task or conversation worktree while retaining its immutable revision history.',
      parametersSchema: { type: 'object', properties: { lineageId: { type: 'string' } }, required: ['lineageId'] },
      execute: ({ lineageId }: { lineageId: string }) => this.lineages.abandonLineage(lineageId),
    });
  }
}
