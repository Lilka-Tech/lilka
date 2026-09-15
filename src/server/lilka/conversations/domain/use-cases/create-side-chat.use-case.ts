import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { MessagesRepository } from '@/server/lilka/messages/domain/repositories/messages.repository';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';
import { ConversationTargetScopeService } from '../services/conversation-target-scope.service';

/**
 * Creates a "side chat": a child conversation derived from a parent chat that
 * carries a snapshot of the parent's context (its non-excluded messages) at
 * creation time. The child inherits the parent's agent, project, workspace and
 * per-conversation ACP options so it behaves like the parent chat, then evolves
 * independently. Side chats are hidden from the main list and reachable only
 * through the parent's side-chats drawer.
 */
@Injectable()
export class CreateSideChatUseCase {
  constructor(
    @InjectPinoLogger(CreateSideChatUseCase.name)
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
    private readonly messagesRepository: MessagesRepository,
    private readonly targetScope: ConversationTargetScopeService,
  ) {}

  async execute(input: { parentConversationId: UUID; title?: string }): Promise<ConversationEntity> {
    const requested = await this.conversationRepository.findConversationById(input.parentConversationId);

    // Side chats fan out from a main chat only. If the requested parent is itself
    // a side chat, flatten the hierarchy to a single level by reparenting to the
    // root conversation. This keeps snapshots derived from the shared root and
    // avoids deep, hidden clone-of-clone trees.
    const parent = requested.parentConversationId ? await this.conversationRepository.findConversationById(requested.parentConversationId) : requested;

    const requestedTitle = input.title?.trim();
    if (requestedTitle !== undefined && (requestedTitle.length === 0 || requestedTitle.length > 200)) {
      throw new BadRequestException('O título da conversa deve conter entre 1 e 200 caracteres.');
    }

    // Revalidate the parent's agent/project scope at creation time. The parent
    // was validated when it was created, but its agent may have been rescoped or
    // unlinked from the project since then; the side chat recreates the
    // agent↔project binding and must not bypass the shared scope guard.
    await this.targetScope.assertTarget({
      kind: parent.kind,
      targetId: parent.targetId ?? null,
      projectId: parent.projectId ?? null,
    });

    const existingSiblings = await this.conversationRepository.findSideChildren(parent.id);
    const title = requestedTitle || this.defaultTitle(parent.title, existingSiblings.length + 1);

    this.logger.info(`Creating side chat from parent ${parent.id} with title "${title}"`);

    // Inherit the fields that make the side chat "the same agent as the parent"
    // working in the same project/workspace. Memory/extraction state is left at
    // defaults so the child tracks its own lifecycle.
    const child = await this.conversationRepository.createConversation({
      title,
      kind: parent.kind,
      surface: parent.surface,
      targetId: parent.targetId ?? null,
      targetName: parent.targetName ?? null,
      projectId: parent.projectId ?? null,
      workspaceSelection: parent.workspaceSelection ?? null,
      baselineSha: parent.baselineSha ?? null,
      sessionContext: parent.sessionContext ?? null,
      sessionContextCwd: parent.sessionContextCwd ?? null,
      acpOptions: parent.acpOptions ?? null,
      parentConversationId: parent.id,
    });

    const cloned = await this.messagesRepository.cloneContextHistoryInto(parent.id, child.id);
    this.logger.info(`Side chat ${child.id} created from parent ${parent.id} with ${cloned} snapshotted messages`);

    // Reload so the returned aggregate carries the cloned messages.
    return this.conversationRepository.findConversationById(child.id);
  }

  private defaultTitle(parentTitle: string, ordinal: number): string {
    const base = parentTitle.trim() || 'Conversa';
    const suffix = ` — lateral ${ordinal}`;
    const maxBase = 200 - suffix.length;
    const trimmedBase = base.length > maxBase ? `${base.slice(0, Math.max(0, maxBase - 1))}…` : base;
    return `${trimmedBase}${suffix}`;
  }
}
