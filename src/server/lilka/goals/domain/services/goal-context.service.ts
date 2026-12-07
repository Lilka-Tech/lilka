import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';

export type GoalContext = {
  conversation: ConversationEntity;
  project: ProjectEntity;
  agentId: string;
};

@Injectable()
export class GoalContextService {
  constructor(
    private readonly conversations: ConversationRepository,
    private readonly projects: ProjectRepository,
  ) {}

  async resolve(conversationId: string): Promise<GoalContext> {
    const conversation = await this.conversations.findConversationMetadataById(conversationId as never).catch(() => null);
    if (!conversation) throw new NotFoundException('GOAL_CONVERSATION_NOT_FOUND');
    if (conversation.kind !== ConversationKind.AGENT) throw new BadRequestException('GOAL_REQUIRES_AGENT_CONVERSATION');
    if (!conversation.projectId) throw new BadRequestException('GOAL_REQUIRES_PROJECT');
    if (!conversation.targetId) throw new BadRequestException('GOAL_REQUIRES_AGENT');
    const project = await this.projects.findById(conversation.projectId);
    if (!project) throw new NotFoundException('GOAL_PROJECT_NOT_FOUND');
    if (!project.harnessSharingEnabled || project.harnessAdoptionStatus !== 'adopted') {
      throw new BadRequestException('GOAL_REQUIRES_HARNESS_SHARING');
    }
    return { conversation, project, agentId: conversation.targetId };
  }
}
