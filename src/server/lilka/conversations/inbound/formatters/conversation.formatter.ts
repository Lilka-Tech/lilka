import { Injectable } from '@nestjs/common';
import type { ConversationEntity } from '../../domain/entities/conversation.entity';
import type { ConversationListItemResponse, ConversationResponse } from '../response-dtos/conversation.response-dto';

@Injectable()
export class ConversationFormatter {
  toItemResponse(entity: ConversationEntity): ConversationResponse {
    return {
      id: entity.id,
      title: entity.title,
      kind: entity.kind,
      surface: entity.surface ?? 'chat',
      targetId: entity.targetId,
      pinned: entity.pinned,
      projectId: entity.projectId ?? null,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
      messages: entity.messages ?? [],
    };
  }

  toListItemResponse(entity: ConversationEntity): ConversationListItemResponse {
    return {
      id: entity.id,
      title: entity.title,
      kind: entity.kind,
      surface: entity.surface ?? 'chat',
      targetId: entity.targetId,
      pinned: entity.pinned,
      projectId: entity.projectId ?? null,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
    };
  }

  toListResponse(entities: ConversationEntity[]): ConversationListItemResponse[] {
    return entities.map((entity) => this.toListItemResponse(entity));
  }
}
