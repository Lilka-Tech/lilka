import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import type { UUID } from '@/server/shared/types/uuid';
import { DiffParserService } from '../services/diff-parser.service';
import type { FileChangeEntry } from '../types/file-change.types';

@Injectable()
export class GetConversationChangesUseCase {
  constructor(
    @InjectPinoLogger(GetConversationChangesUseCase.name)
    private readonly logger: PinoLogger,
    @InjectRepository(ConversationEntity)
    private readonly conversationRepository: Repository<ConversationEntity>,
    @InjectRepository(ProjectEntity)
    private readonly projectRepository: Repository<ProjectEntity>,
    private readonly bashAdapter: BashAdapter,
    private readonly diffParserService: DiffParserService,
  ) {}

  async execute(conversationId: UUID, projectId: UUID): Promise<FileChangeEntry[]> {
    this.logger.info(`Getting changes for conversation=${conversationId} project=${projectId}`);

    const conversation = await this.conversationRepository.findOne({ where: { id: conversationId } });
    if (!conversation) {
      this.logger.warn(`Conversation not found: ${conversationId}`);
      return [];
    }

    const baselineSha = conversation.baselineSha;
    if (!baselineSha) {
      this.logger.info('No baselineSha on conversation, returning empty');
      return [];
    }

    const project = await this.projectRepository.findOne({ where: { id: projectId } });
    if (!project?.localFolderPath) {
      this.logger.warn(`Project not found or has no localFolderPath: ${projectId}`);
      return [];
    }

    const cwd = project.localFolderPath;

    try {
      const diffOutput = await this.bashAdapter.runBashWithArgs('git', ['diff', baselineSha, '--unified=3'], undefined, undefined, cwd);
      const entries = this.diffParserService.parse(diffOutput);
      this.logger.info(`Found ${entries.length} file change(s)`);
      return entries;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Failed to get git diff: ${message}`);
      return [];
    }
  }
}
