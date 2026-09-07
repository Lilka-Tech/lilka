import { homedir } from 'node:os';
import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

import { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';
import { assertProjectDeletionHasNoOwnedResources, deleteProjectLocalMetadata } from '../services/project-deletion-policy';

@Injectable()
export class DeleteProjectUseCase {
  constructor(
    @InjectPinoLogger(DeleteProjectUseCase.name)
    private readonly logger: PinoLogger,
    @Inject(ProjectRepository) private readonly projectRepository: ProjectRepository,
    @Inject(DataSource) private readonly dataSource: DataSource,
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

      await runSerializedTransaction(this.dataSource, async (manager) => {
        await assertProjectDeletionHasNoOwnedResources(manager, id);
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
      });
      this.logger.info(`cleared projectId from associated conversations and deleted project=${id} atomically`);
      this.logger.debug(`completed id=${id}`);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
