import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial, Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';

@Injectable()
export class CreateConversationUseCase {
  constructor(
    @InjectPinoLogger(CreateConversationUseCase.name)
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
    @Optional() @InjectRepository(ProjectEntity) private readonly projects?: Repository<ProjectEntity>,
    @Optional() private readonly bash?: BashAdapter,
  ) {}

  async execute(data: DeepPartial<ConversationEntity>): Promise<ConversationEntity> {
    this.logger.info(`Creating conversation with title ${data.title}`);

    const baselineSha = data.baselineSha ?? (await this.resolveBaselineSha(data.projectId as string | null | undefined));

    const conversation = await this.conversationRepository.createConversation({
      title: data.title,
      kind: data.kind,
      surface: data.surface ?? ConversationSurface.CHAT,
      targetId: data.targetId ?? null,
      targetName: data.targetName ?? null,
      projectId: data.projectId ?? null,
      linkedTaskId: data.linkedTaskId ?? null,
      baselineSha,
    });

    this.logger.info(`Conversation with id ${conversation.id} created (baselineSha=${baselineSha ?? 'none'})`);

    return conversation;
  }

  private async resolveBaselineSha(projectId: string | null | undefined): Promise<string | null> {
    if (!projectId || !this.projects || !this.bash) return null;
    try {
      const project = await this.projects.findOne({ where: { id: projectId } });
      if (!project?.localFolderPath) return null;
      const sha = (await this.bash.runBashWithArgs('git', ['rev-parse', '--verify', 'HEAD'], undefined, undefined, project.localFolderPath)).trim();
      if (/^[0-9a-f]{7,64}$/i.test(sha)) return sha;
      return null;
    } catch {
      this.logger.info('Could not resolve git HEAD for project baseline — non-git or unavailable');
      return null;
    }
  }
}
