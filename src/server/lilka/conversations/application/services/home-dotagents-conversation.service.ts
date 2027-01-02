import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { IsNull, Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { parsePortableConversationMarkdown, serializePortableConversationMarkdown } from '@/server/lilka/harness/history/portable-zed-history.codec';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { parseFrontmatterMarkdown } from '@/server/shared/dotagents';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationEntity } from '../../domain/entities/conversation.entity';

const SYNC_COOLDOWN_MS = 2_000;

function slugifySegment(value: string, fallback = 'item'): string {
  const normalized = value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return normalized || fallback;
}

/**
 * Manages durable persistence and hydration for Home (global, project-less)
 * conversations exclusively under the user's `~/.agents` directory
 * (`~/.agents/agents/<slug>/conversations/*.md`). Project-scoped conversations
 * (`projectId !== null`) are never read or written by this service.
 */
@Injectable()
export class HomeDotAgentsConversationService {
  private lastSyncedAt = 0;
  private inflightSync: Promise<void> | null = null;

  constructor(
    @InjectPinoLogger(HomeDotAgentsConversationService.name)
    private readonly logger: PinoLogger,
    @InjectRepository(ConversationEntity)
    private readonly conversations: Repository<ConversationEntity>,
    @InjectRepository(AgentEntity)
    private readonly agents: Repository<AgentEntity>,
    @Optional()
    @InjectRepository(MessageEntity)
    private readonly messages?: Repository<MessageEntity>,
  ) {}

  resolveUserAgentsRoot(): string {
    return resolveDotAgentsUserRoot();
  }

  async syncFromUserAgentsDir(options?: { force?: boolean; rootOverride?: string }): Promise<void> {
    if (!options?.force && !options?.rootOverride && Date.now() - this.lastSyncedAt < SYNC_COOLDOWN_MS) {
      return;
    }
    if (this.inflightSync && !options?.rootOverride) return this.inflightSync;

    const run = this.performSync(options?.rootOverride ?? this.resolveUserAgentsRoot());
    if (!options?.rootOverride) {
      this.inflightSync = run;
    }
    try {
      await run;
      if (!options?.rootOverride) this.lastSyncedAt = Date.now();
    } finally {
      if (this.inflightSync === run) this.inflightSync = null;
    }
  }

  private async performSync(root: string): Promise<void> {
    const agentsDir = join(root, 'agents');
    let agentDirs: string[] = [];
    try {
      const entries = await readdir(agentsDir, { withFileTypes: true });
      agentDirs = entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.')).map((entry) => entry.name);
    } catch {
      return;
    }

    const globalAgents = await this.agents.find({ where: { scopeProjectId: IsNull() } });
    const agentBySlug = new Map<string, AgentEntity>();
    for (const agent of globalAgents) {
      agentBySlug.set(slugifySegment(agent.name, 'agent'), agent);
    }
    const defaultGlobalAgent = agentBySlug.get('lilkagent') ?? globalAgents[0] ?? null;

    for (const slug of agentDirs) {
      const convDir = join(agentsDir, slug, 'conversations');
      let files: string[] = [];
      try {
        files = (await readdir(convDir)).filter((name) => name.endsWith('.md')).sort();
      } catch {
        continue;
      }

      const targetAgent = agentBySlug.get(slugifySegment(slug, slug)) ?? defaultGlobalAgent;

      for (const fileName of files) {
        const fullPath = join(convDir, fileName);
        let raw = '';
        try {
          raw = await readFile(fullPath, 'utf8');
        } catch {
          continue;
        }
        const parsed = parsePortableConversationMarkdown(raw, {
          fallbackIdSeed: `home:${slug}:${fileName}`,
          fallbackTitle: fileName.replace(/\.md$/i, ''),
        });
        const id = parsed.metadata.id as UUID;
        const existing = await this.conversations.findOne({ where: { id } });
        // Never overwrite or hijack a project-scoped conversation.
        if (existing?.projectId) continue;

        if (!existing) {
          const surface = parsed.metadata.surface === 'code' ? ConversationSurface.CODE : ConversationSurface.CHAT;
          await runSerializedRepositoryWrite(this.conversations, () =>
            this.conversations.save(
              this.conversations.create({
                id,
                title: parsed.metadata.title.slice(0, 200),
                kind: ConversationKind.AGENT,
                surface,
                targetId: targetAgent?.id ?? null,
                targetName: targetAgent?.name ?? slug,
                projectId: null,
                parentConversationId: (parsed.metadata.parentConversationId as UUID | null) ?? null,
                parentHistoryAccess: parsed.metadata.parentHistoryAccess !== false,
                isSubagent: Boolean(parsed.metadata.isSubagent),
                userControlled: Boolean(parsed.metadata.userControlled),
                settled: Boolean(parsed.metadata.settled),
                createdAt: new Date(parsed.metadata.createdAt),
                updatedAt: new Date(parsed.metadata.updatedAt),
              }),
            ),
          );
        }

        if (this.messages && parsed.messages.length > 0) {
          const existingCount = await this.messages.count({ where: { conversationId: id } });
          if (existingCount === 0) {
            const baseMs = Date.parse(parsed.metadata.createdAt) || Date.now();
            const messageRepo = this.messages;
            const rows = parsed.messages.map((msg, idx) =>
              messageRepo.create({
                conversationId: id,
                role: msg.role as MessageRole,
                content: msg.content,
                streamParts: (msg.streamParts as never) ?? null,
                createdAt: new Date(baseMs + idx * 1_000),
              }),
            );
            await runSerializedRepositoryWrite(messageRepo, () => messageRepo.save(rows));
          }
        }
      }
    }
  }

  async projectHomeConversation(conversationId: UUID, rootOverride?: string): Promise<void> {
    const conversation = await this.conversations.findOne({ where: { id: conversationId } });
    // Strict boundary: only project-less Home conversations belong in ~/.agents.
    if (!conversation || conversation.projectId) return;

    const root = rootOverride ?? this.resolveUserAgentsRoot();
    const agentSlug = await this.resolveAgentSlug(conversation);
    const convDir = join(root, 'agents', agentSlug, 'conversations');
    await mkdir(convDir, { recursive: true });

    const orderedMessages = this.messages
      ? await this.messages.find({
          where: { conversationId: conversation.id },
          order: { createdAt: 'ASC', id: 'ASC' },
        })
      : [];

    const markdown = serializePortableConversationMarkdown({
      metadata: {
        id: conversation.id,
        title: conversation.title || 'Conversation',
        surface: conversation.surface ?? ConversationSurface.CHAT,
        archived: false,
        settled: Boolean(conversation.settled),
        parentConversationId: conversation.parentConversationId ?? null,
        parentHistoryAccess: conversation.parentHistoryAccess !== false,
        isSubagent: Boolean(conversation.isSubagent),
        userControlled: Boolean(conversation.userControlled),
        createdAt: (conversation.createdAt ?? new Date()).toISOString(),
        updatedAt: (conversation.updatedAt ?? new Date()).toISOString(),
      },
      messages: orderedMessages.map((msg) => ({
        role: msg.role,
        content: typeof msg.content === 'string' ? msg.content : (msg.content as Array<Record<string, unknown>>),
        streamParts: Array.isArray(msg.streamParts) ? (msg.streamParts as Array<Record<string, unknown>>) : null,
      })),
    });

    const targetFile = join(convDir, `${slugifySegment(conversation.title || conversation.id, conversation.id)}.md`);
    await this.removePreviousFileForId(convDir, conversation.id, targetFile);
    await writeFile(targetFile, markdown, 'utf8');
  }

  async deleteHomeConversation(conversationId: UUID, rootOverride?: string): Promise<void> {
    const root = rootOverride ?? this.resolveUserAgentsRoot();
    const agentsDir = join(root, 'agents');
    let agentDirs: string[] = [];
    try {
      const entries = await readdir(agentsDir, { withFileTypes: true });
      agentDirs = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    } catch {
      return;
    }

    for (const slug of agentDirs) {
      const convDir = join(agentsDir, slug, 'conversations');
      await this.removePreviousFileForId(convDir, conversationId, null);
    }
  }

  private async resolveAgentSlug(conversation: ConversationEntity): Promise<string> {
    if (conversation.targetName?.trim()) return slugifySegment(conversation.targetName, 'lilkagent');
    if (conversation.targetId) {
      const agent = await this.agents.findOne({ where: { id: conversation.targetId } });
      if (agent?.name) return slugifySegment(agent.name, 'lilkagent');
    }
    return 'lilkagent';
  }

  private async removePreviousFileForId(convDir: string, conversationId: string, keepPath: string | null): Promise<void> {
    let files: string[] = [];
    try {
      files = (await readdir(convDir)).filter((name) => name.endsWith('.md'));
    } catch {
      return;
    }
    for (const fileName of files) {
      const fullPath = join(convDir, fileName);
      if (keepPath && fullPath === keepPath) continue;
      try {
        const content = await readFile(fullPath, 'utf8');
        const { frontmatter } = parseFrontmatterMarkdown(content);
        if (frontmatter.id === conversationId) {
          await rm(fullPath, { force: true });
        }
      } catch (error) {
        this.logger.warn(`Failed inspecting Home conversation file ${fullPath}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}
