import { Injectable, NotFoundException } from '@nestjs/common';
import { QueryConversationByIdUseCase } from '@/server/lilka/conversations/domain/use-cases/query-conversation-by-id.use-case';
import { QueryConversationsUseCase } from '@/server/lilka/conversations/domain/use-cases/query-conversations.use-case';
import { UpdateConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/update-conversation.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationProjectContract } from '../../domain/contracts/conversation-project.contract';

@Injectable()
export class ConversationProjectAdapter implements ConversationProjectContract {
  constructor(
    private readonly queryConversationByIdUseCase: QueryConversationByIdUseCase,
    private readonly queryConversationsUseCase: QueryConversationsUseCase,
    private readonly updateConversationUseCase: UpdateConversationUseCase,
  ) {}

  async updateProjectId(conversationId: string, projectId: string | null): Promise<void> {
    await this.updateConversationUseCase.execute({ id: conversationId as UUID, projectId: projectId as UUID | null });
  }

  async findConversationById(conversationId: string): Promise<{ id: string; projectId?: string | null } | null> {
    try {
      const conversation = await this.queryConversationByIdUseCase.execute(conversationId as UUID);
      return { id: conversation.id, projectId: conversation.projectId };
    } catch (error) {
      if (error instanceof NotFoundException) {
        return null;
      }
      throw error;
    }
  }

  async clearProjectIdByProject(projectId: string): Promise<void> {
    const conversations = await this.queryConversationsUseCase.execute({ projectId: projectId as UUID });
    for (const conversation of conversations) {
      await this.updateConversationUseCase.execute({ id: conversation.id, projectId: null });
    }
  }

  async findConversationIdsByProjectId(projectId: string): Promise<string[]> {
    const conversations = await this.queryConversationsUseCase.execute({ projectId: projectId as UUID });
    return conversations.map((conversation) => conversation.id);
  }
}
