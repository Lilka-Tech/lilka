import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { MessagesRepository } from '@/server/lilka/messages/domain/repositories/messages.repository';
import { ContextSourceOwner } from '@/server/lilka/messages/domain/services/context-source-owner';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';
import { ConversationTargetScopeService } from '../services/conversation-target-scope.service';

/**
 * Creates a "side chat": a child conversation that runs in parallel with a
 * parent chat. Unlike a plain clone, the side chat starts with an EMPTY visible
 * history (it reads as a fresh conversation in the UI). The parent's context is
 * injected as hidden session context — a framing note that explains this is a
 * complementary side chat plus a transcript of the parent's messages at creation
 * time — so the agent understands what the user is working on without the child
 * appearing to have replayed the parent conversation. The child inherits the
 * parent's agent, project, workspace and per-conversation ACP options so it uses
 * the same provider/agent, then evolves independently. Side chats are hidden
 * from the main list and reachable only through the parent's side-chats panel.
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

  async execute(input: { parentConversationId: UUID; title?: string; parentHistoryAccess?: boolean }): Promise<ConversationEntity> {
    const contextOwner = new ContextSourceOwner();
    try {
      return await this.executeOwned(input, contextOwner);
    } finally {
      contextOwner.close();
    }
  }

  private async executeOwned(
    input: { parentConversationId: UUID; title?: string; parentHistoryAccess?: boolean },
    contextOwner: ContextSourceOwner,
  ): Promise<ConversationEntity> {
    const requested = await this.metadata(input.parentConversationId);

    // Side chats fan out from a main chat only. If the requested parent is itself
    // a side chat, flatten the hierarchy to a single level by reparenting to the
    // root conversation. This keeps snapshots derived from the shared root and
    // avoids deep, hidden clone-of-clone trees.
    const parent = requested.parentConversationId ? await this.metadata(requested.parentConversationId) : requested;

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

    // Build the hidden context injected into the subagent. When the subagent was
    // created WITH access to the parent's history, inject a framing note plus a
    // transcript of the parent's context messages at creation time. When created
    // WITHOUT access, inject only the minimal framing note (no transcript), so
    // the subagent still knows it complements a parent but cannot read its
    // history. Stored as sessionContext (injected at generation, never shown as
    // chat history), so the child reads as a fresh conversation.
    const parentHistoryAccess = input.parentHistoryAccess ?? true;
    const parentHistory = parentHistoryAccess ? await this.messagesRepository.findContextHistoryByConversationId(parent.id, contextOwner) : [];
    const sideChatContext = this.buildSideChatContext(parent.title, parentHistory, parentHistoryAccess);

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
      sessionContext: sideChatContext,
      sessionContextCwd: parent.sessionContextCwd ?? null,
      acpOptions: parent.acpOptions ?? null,
      parentConversationId: parent.id,
      parentHistoryAccess,
    });

    this.logger.info(
      `Side chat ${child.id} created from parent ${parent.id} (parentHistoryAccess=${parentHistoryAccess}, ${parentHistory.length} source messages)`,
    );

    // Reload so the returned aggregate is consistent (empty visible history).
    return this.metadata(child.id);
  }

  /**
   * Toggles whether a side chat receives the parent's history as hidden context.
   * Only allowed while the side chat has NO visible messages yet (its context is a
   * pure snapshot with nothing built on top); re-derives `sessionContext` from the
   * parent so the choice takes effect. Throws once the side chat has started.
   */
  async setParentHistoryAccess(input: { conversationId: UUID; parentHistoryAccess: boolean }): Promise<ConversationEntity> {
    const contextOwner = new ContextSourceOwner();
    try {
      return await this.setParentHistoryAccessOwned(input, contextOwner);
    } finally {
      contextOwner.close();
    }
  }

  private async setParentHistoryAccessOwned(
    input: { conversationId: UUID; parentHistoryAccess: boolean },
    contextOwner: ContextSourceOwner,
  ): Promise<ConversationEntity> {
    const child = await this.metadata(input.conversationId);
    if (!child.parentConversationId) {
      throw new BadRequestException('Apenas chats laterais possuem contexto do chat principal.');
    }
    if (await this.messagesRepository.hasConversationMessages(child.id)) {
      throw new BadRequestException('O contexto só pode ser alterado antes da primeira mensagem do chat lateral.');
    }
    if (child.parentHistoryAccess === input.parentHistoryAccess) return child;

    const parent = await this.metadata(child.parentConversationId);
    const parentHistory = input.parentHistoryAccess ? await this.messagesRepository.findContextHistoryByConversationId(parent.id, contextOwner) : [];
    const sessionContext = this.buildSideChatContext(parent.title, parentHistory, input.parentHistoryAccess);

    this.logger.info(`Re-deriving side chat ${child.id} context (parentHistoryAccess=${input.parentHistoryAccess})`);
    return this.conversationRepository.updateConversation(
      child.id,
      {
        parentHistoryAccess: input.parentHistoryAccess,
        sessionContext,
      },
      { includeMessages: false },
    );
  }

  async takeOverSubagent(conversationId: UUID): Promise<ConversationEntity> {
    const child = await this.metadata(conversationId);
    if (!child.parentConversationId) {
      throw new BadRequestException('Apenas subagents vinculados a uma conversa podem ser assumidos pelo usuário.');
    }
    if (child.userControlled && child.isSubagent) return child;

    this.logger.info(`User taking control of subagent conversation ${child.id}`);
    return this.conversationRepository.updateConversation(
      child.id,
      {
        isSubagent: true,
        userControlled: true,
      },
      { includeMessages: false },
    );
  }

  /** Renders the parent transcript + side-chat framing as an injectable context block. */
  private buildSideChatContext(parentTitle: string, parentHistory: MessageEntity[], parentHistoryAccess: boolean): string {
    const title = parentTitle.trim() || 'Conversa';
    if (!parentHistoryAccess) {
      return [
        'You are a SUBAGENT: a separate, parallel conversation that complements a parent conversation.',
        `The parent conversation is titled "${title}".`,
        'You do NOT have access to the parent conversation history; work only from what the user tells you in this chat.',
      ].join('\n');
    }

    const framing = [
      'You are a SUBAGENT: a separate, parallel conversation that complements a parent conversation.',
      `The parent conversation is titled "${title}".`,
      'Use the parent transcript below only as background context for what the user has been working on.',
      'This subagent has its own fresh history; do not assume the messages below happened in this chat.',
    ].join('\n');

    const transcript = this.renderTranscript(parentHistory);
    if (!transcript) return framing;
    return `${framing}\n\n--- Parent conversation transcript (background) ---\n${transcript}`;
  }

  private renderTranscript(history: MessageEntity[]): string {
    const lines: string[] = [];
    for (const message of history) {
      const speaker =
        message.role === MessageRole.USER
          ? 'User'
          : message.role === MessageRole.ASSISTANT
            ? 'Assistant'
            : message.role === MessageRole.TOOL
              ? 'Tool'
              : 'System';
      const text = (
        message.role === MessageRole.USER ? (message.input?.trim() ?? this.contentToText(message.content)) : this.contentToText(message.content)
      ).trim();
      if (text) lines.push(`${speaker}: ${text}`);
    }
    return lines.join('\n\n');
  }

  private contentToText(value: unknown): string {
    if (!value) return '';
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map((item) => this.contentToText(item)).join('');
    if (typeof value !== 'object') return '';
    const record = value as Record<string, unknown>;
    if (typeof record.text === 'string') return record.text;
    if ('content' in record) return this.contentToText(record.content);
    return '';
  }

  private defaultTitle(parentTitle: string, ordinal: number): string {
    const base = parentTitle.trim() || 'Conversa';
    const suffix = ` — lateral ${ordinal}`;
    const maxBase = 200 - suffix.length;
    const trimmedBase = base.length > maxBase ? `${base.slice(0, Math.max(0, maxBase - 1))}…` : base;
    return `${trimmedBase}${suffix}`;
  }

  private metadata(id: string) {
    const repository = this.conversationRepository as unknown as {
      findConversationMetadataById?: (id: string) => Promise<import('../entities/conversation.entity').ConversationEntity>;
      findConversationById: (id: string) => Promise<import('../entities/conversation.entity').ConversationEntity>;
    };
    return (repository.findConversationMetadataById ?? repository.findConversationById).call(repository, id);
  }
}
