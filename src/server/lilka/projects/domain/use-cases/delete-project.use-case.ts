import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';

import { ConversationProjectContract } from '../contracts/conversation-project.contract';
import { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

@Injectable()
export class DeleteProjectUseCase {
  constructor(
    @InjectPinoLogger(DeleteProjectUseCase.name)
    private readonly logger: PinoLogger,
    @Inject(ProjectRepository) private readonly projectRepository: ProjectRepository,
    @Inject(ConversationProjectContract) private readonly conversationProjectContract: ConversationProjectContract,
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

      await this.conversationProjectContract.clearProjectIdByProject(id);
      this.logger.info(`cleared projectId from associated conversations for project=${id}`);

      await this.dataSource.transaction(async (manager) => {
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
        await manager.getRepository(ProjectEntity).delete(id);
      });
      this.logger.debug(`completed id=${id}`);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
