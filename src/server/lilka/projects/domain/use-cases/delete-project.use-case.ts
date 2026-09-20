import { homedir } from 'node:os';
import { ConflictException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { McpConnectionContract } from '@/server/lilka/mcps/domain/contracts/mcp-connection.contract';
import { removeRecordingFileBestEffort } from '@/server/lilka/recordings/domain/services/recording-storage';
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
  ) {}

  async execute(id: string): Promise<void> {
    this.logger.debug(`input=${JSON.stringify({ id })}`);
    try {
      const existing = await this.projectRepository.findById(id);
      if (!existing) {
        this.logger.warn(`not found id=${id}`);
        throw new NotFoundException(`Project ${id} not found`);
      }
      if (existing.localFolderPath === homedir()) {
        throw new ConflictException('O projeto Default/Home é protegido e não pode ser excluído. Você pode renomeá-lo e editar suas configurações.');
      }

      const sideEffects = await runSerializedTransaction(this.dataSource, async (manager) => {
        const effects = await cascadeDeleteProjectOwnedResources(manager, id);
        await manager.query(`UPDATE conversation_entity SET projectId = NULL WHERE projectId = ?`, [id]);
        for (const table of [
          'custom_tool_execution_trace',
          'custom_tool_approval',
          'custom_tool_mcp_binding',
          'custom_tool_secret',
          'custom_tool_revision',
          'custom_tool_pack',
        ])
          await manager.query(`DELETE FROM ${table} WHERE projectId = ?`, [id]);
        await manager.query(`DELETE FROM tools WHERE projectId = ?`, [id]);
        await deleteProjectLocalMetadata(manager, id);
        await manager.getRepository(ProjectEntity).delete(id);
        return effects;
      });

      await this.runPostCommitSideEffects(sideEffects);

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
  private async runPostCommitSideEffects(sideEffects: ProjectDeletionSideEffects): Promise<void> {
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
  }
}
