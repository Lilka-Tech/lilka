import type { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import type { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import type { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import type { UUID } from '@/server/shared/types/uuid';

export abstract class ConversationContract {
  abstract create(input: {
    title: string;
    kind: ConversationKind;
    surface?: ConversationSurface;
    targetId?: UUID | null;
    targetName?: string | null;
    projectId?: UUID | null;
    parentConversationId?: UUID | null;
  }): Promise<ConversationEntity>;
  abstract queryById(id: UUID): Promise<ConversationEntity>;
  abstract touch(id: UUID): Promise<ConversationEntity>;
  abstract updateTitle(id: UUID, title: string): Promise<ConversationEntity>;
}
