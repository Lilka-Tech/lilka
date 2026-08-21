import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TaskRevisionRepository } from '@/server/lilka/workspace-lineages/domain/repositories/task-revision.repository';
import { ConversationWorkspaceResolverService } from '@/server/lilka/workspace-lineages/domain/services/conversation-workspace-resolver.service';
import { WorkspaceGitService } from '@/server/lilka/workspace-lineages/domain/services/workspace-git.service';
import { WorkspaceLineageService } from '@/server/lilka/workspace-lineages/domain/services/workspace-lineage.service';
import type { UUID } from '@/server/shared/types/uuid';
import { DiffParserService } from '../services/diff-parser.service';
import type { FileChangeEntry } from '../types/file-change.types';

@Injectable()
export class GetConversationChangesUseCase {
  constructor(
    @InjectPinoLogger(GetConversationChangesUseCase.name)
    private readonly logger: PinoLogger,
    private readonly workspaceResolver: ConversationWorkspaceResolverService,
    private readonly git: WorkspaceGitService,
    private readonly diffParserService: DiffParserService,
    private readonly revisions: TaskRevisionRepository,
    private readonly lineages: WorkspaceLineageService,
  ) {}

  async executeTask(taskId: string): Promise<{ changes: FileChangeEntry[]; revisionId: string | null }> {
    this.logger.info(`Getting changes for task=${taskId}`);
    const result = await this.lineages.queryRevisionByTask(taskId);
    if (!result) return { changes: [], revisionId: null };

    const diffOutput = await this.git.diffBetween(result.lineage.repositoryPath, result.revision.baseSha, result.revision.headSha);
    const changes = this.diffParserService.parse(diffOutput);
    this.logger.info(`Found ${changes.length} file change(s) for task=${taskId}`);
    return { changes, revisionId: result.revision.id };
  }

  async execute(
    conversationId: UUID,
    projectId: UUID,
  ): Promise<{
    version: 1;
    changes: FileChangeEntry[];
    revisionId: string | null;
    diffVersion: string;
    lineage: {
      id: string;
      status: string;
      pendingFeedback: boolean;
      promotionEligibleAt: Date | null;
      promotionError: string | null;
      promotedRevisionId: string | null;
    } | null;
  }> {
    this.logger.info(`Getting changes for conversation=${conversationId} project=${projectId}`);

    const workspace = await this.workspaceResolver.resolve(conversationId, projectId);
    if (!workspace) {
      this.logger.info('Conversation has no Git workspace (default or unscoped project)');
      return { version: 1, changes: [], revisionId: null, diffVersion: 'none', lineage: null };
    }
    const workspaceLineages = workspace.lineages?.length ? workspace.lineages : [workspace.lineage];
    const repositoryDiffs = await Promise.all(
      workspaceLineages.map(async (lineage) => {
        const worktreePath = lineage.activeWorktreePath ?? workspace.worktreePath;
        const baseSha = lineage.baseSha ?? workspace.baseSha;
        if (!worktreePath) throw new Error(`Workspace lineage ${lineage.id} has no active worktree.`);
        const diff = await this.git.diffIncludingUntracked(worktreePath, baseSha);
        return { lineage, diff };
      }),
    );
    const gitEntries = repositoryDiffs.flatMap(({ lineage, diff }) =>
      this.diffParserService.parse(diff).map((entry) => ({
        ...entry,
        ...(workspaceLineages.length > 1
          ? {
              repositoryId: lineage.repositoryId ?? lineage.id,
              repositoryRelativePath: lineage.repositoryRelativePath ?? '.',
              workspaceRelativePath: [lineage.repositoryRelativePath === '.' ? '' : lineage.repositoryRelativePath, entry.path].filter(Boolean).join('/'),
            }
          : {}),
      })),
    );
    const workspaceFilesDiff = workspace.workspaceFiles
      ? await this.git.diffIncludingUntracked(workspace.workspaceFiles.workspacePath, workspace.workspaceFiles.baseSha)
      : null;
    const workspaceFileEntries = workspace.workspaceFiles
      ? this.diffParserService.parse(workspaceFilesDiff ?? '').map((entry) => ({
          ...entry,
          repositoryId: workspace.workspaceFiles?.repositoryId,
          repositoryRelativePath: workspace.workspaceFiles?.repositoryRelativePath,
          workspaceRelativePath: entry.path,
        }))
      : [];
    const entries = [...workspaceFileEntries, ...gitEntries];
    const latestRevision = (await this.revisions.findByLineageId(workspace.lineage.id)).at(-1) ?? null;
    const diffVersion = createHash('sha256')
      .update(
        [
          workspace.workspaceFiles ? `${workspace.workspaceFiles.repositoryId}\0${workspace.workspaceFiles.baseSha}\0${workspaceFilesDiff ?? ''}` : '',
          ...repositoryDiffs.map(({ lineage, diff }) => `${lineage.id}\0${lineage.continuationHeadSha}\0${diff}`),
        ].join('\0'),
      )
      .digest('hex');
    this.logger.info(`Found ${entries.length} file change(s)`);
    return {
      version: 1,
      changes: entries,
      revisionId: workspaceLineages.length === 1 ? (latestRevision?.id ?? null) : null,
      diffVersion,
      lineage: {
        id: workspace.lineage.id,
        status: workspace.lineage.status,
        pendingFeedback: workspace.lineage.pendingFeedback,
        promotionEligibleAt: workspace.lineage.promotionEligibleAt ?? null,
        promotionError: workspace.lineage.promotionError ?? null,
        promotedRevisionId: workspace.lineage.promotedRevisionId ?? null,
      },
    };
  }
}
