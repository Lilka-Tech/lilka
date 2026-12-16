import { Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { McpConnectionContract } from '@/server/lilka/mcps/domain/contracts/mcp-connection.contract';
import { removeRecordingFileBestEffort } from '@/server/lilka/recordings/domain/services/recording-storage';
import { WorkBrowserPort } from '@/server/lilka/tools/domain/contracts/work-browser.port';
import { TriggerRuntimeNotifierContract } from '@/server/lilka/triggers/domain/contracts/trigger-runtime-notifier.contract';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';

import { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';
import { cascadeDeleteProjectOwnedResources, deleteProjectLocalMetadata, type ProjectDeletionSideEffects } from '../services/project-deletion-policy';

@Injectable()
export class DeleteProjectUseCase {
  constructor(
    @InjectPinoLogger(DeleteProjectUseCase.name)
    private readonly logger: PinoLogger,
    @Inject(ProjectRepository) private readonly projectRepository: ProjectRepository,
    @Inject(DataSource) private readonly dataSource: DataSource,
    @Optional() private readonly triggerRuntimeNotifier?: TriggerRuntimeNotifierContract,
    @Optional() @Inject(McpConnectionContract) private readonly mcpConnection?: McpConnectionContract,
    @Optional() private readonly workBrowser?: WorkBrowserPort,
  ) {}

  async execute(id: string): Promise<void> {
    this.logger.debug(`input=${JSON.stringify({ id })}`);
    try {
      const existing = await this.projectRepository.findById(id);
      if (!existing) {
        this.logger.warn(`not found id=${id}`);
        throw new NotFoundException(`Project ${id} not found`);
      }
      const sideEffects = await runSerializedTransaction(this.dataSource, async (manager) => {
        const effects = await cascadeDeleteProjectOwnedResources(manager, id);
        await manager.query(`UPDATE conversation_entity SET projectId = NULL WHERE projectId = ?`, [id]);
        const rawProjectTables = [
          'custom_tool_execution_trace',
          'custom_tool_approval',
          'custom_tool_mcp_binding',
          'custom_tool_secret',
          'custom_tool_revision',
          'custom_tool_pack',
          'tools',
        ];
        const existingRows = (await manager.query(
          `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${rawProjectTables.map(() => '?').join(', ')})`,
          rawProjectTables,
        )) as Array<{ name?: string }>;
        const existingTables = new Set(existingRows.map((row) => row.name));
        for (const table of rawProjectTables) {
          if (existingTables.has(table)) await manager.query(`DELETE FROM ${table} WHERE projectId = ?`, [id]);
        }
        await deleteProjectLocalMetadata(manager, id);
        await manager.getRepository(ProjectEntity).delete(id);
        return effects;
      });

      await this.runPostCommitSideEffects(id, sideEffects);

      this.logger.info(`cascade-deleted owned resources and project=${id} atomically`);
      this.logger.debug(`completed id=${id}`);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  /**
   * Tear down runtime/filesystem state for cascaded resources after the database
   * transaction has committed. Each effect is best-effort: the rows are already
   * gone, so a failure here is logged rather than propagated to avoid leaving the
   * project half-deleted.
   */
  private async runPostCommitSideEffects(projectId: string, sideEffects: ProjectDeletionSideEffects): Promise<void> {
    for (const trigger of sideEffects.triggers) {
      try {
        this.triggerRuntimeNotifier?.notifyDeleted(trigger);
      } catch (error) {
        this.logger.warn(`trigger runtime teardown failed id=${trigger.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    for (const mcpId of sideEffects.mcpIds) {
      try {
        await this.mcpConnection?.disconnect(mcpId as UUID);
      } catch (error) {
        this.logger.warn(`mcp disconnect failed id=${mcpId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    for (const recording of sideEffects.recordings) {
      await removeRecordingFileBestEffort(recording.projectId, recording.filename);
    }
    if (this.workBrowser?.isAvailable()) {
      try {
        await this.workBrowser.deleteProfile(projectId);
      } catch (error) {
        this.logger.warn(`work browser profile cleanup failed projectId=${projectId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}
