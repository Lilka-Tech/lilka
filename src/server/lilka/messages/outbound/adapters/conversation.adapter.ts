import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import type { UpdateConversationInput } from '@/server/lilka/conversations/domain/types/update-conversation.input';
import { CreateConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/create-conversation.use-case';
import { QueryConversationByIdUseCase } from '@/server/lilka/conversations/domain/use-cases/query-conversation-by-id.use-case';
import { UpdateConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/update-conversation.use-case';
import type { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import type { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationContract } from '../../domain/contracts/conversation.contract';

@Injectable()
export class ConversationAdapter implements ConversationContract {
  constructor(
    @InjectPinoLogger(ConversationAdapter.name)
    private readonly logger: PinoLogger,
    private readonly createConversationUseCase: CreateConversationUseCase,
    private readonly queryConversationByIdUseCase: QueryConversationByIdUseCase,
    private readonly updateConversationUseCase: UpdateConversationUseCase,
    @Optional() private readonly conversations?: ConversationRepository,
  ) {}

  async create(input: {
    title: string;
    kind: ConversationKind;
    surface?: ConversationSurface;
    targetId?: UUID | null;
    targetName?: string | null;
    projectId?: UUID | null;
    parentConversationId?: UUID | null;
  }): Promise<ConversationEntity> {
    this.logger.info(
      `input=${JSON.stringify({ title: input.title, kind: input.kind, surface: input.surface, targetId: input.targetId, projectId: input.projectId })}`,
    );
    const conversation = await this.createConversationUseCase.execute(input);
    this.logger.debug(`completed id=${conversation.id}`);
    return conversation;
  }

  async queryById(id: UUID): Promise<ConversationEntity> {
    this.logger.info(`id=${id}`);
    const conversation = this.conversations ? await this.conversations.findConversationMetadataById(id) : await this.queryConversationByIdUseCase.execute(id);
    this.logger.debug(`completed`);
    return conversation;
  }

  async touch(id: UUID): Promise<ConversationEntity> {
    this.logger.info(`id=${id}`);
    const conversation = await this.updateConversationUseCase.execute({ id, settled: false, updatedAt: new Date() });
    this.logger.debug(`completed`);
    return conversation;
  }

  async updateTitle(id: UUID, title: string): Promise<ConversationEntity> {
    this.logger.debug(`input=${JSON.stringify({ id, titleLength: title.length })}`);
    const conversation = await this.updateConversationUseCase.execute({ id, title });
    this.logger.debug(`completed`);
    return conversation;
  }

  async update(id: UUID, input: Omit<UpdateConversationInput, 'id'>): Promise<ConversationEntity> {
    this.logger.debug(`update id=${id}`);
    const conversation = await this.updateConversationUseCase.execute({ id, ...input });
    this.logger.debug(`completed`);
    return conversation;
  }
}
