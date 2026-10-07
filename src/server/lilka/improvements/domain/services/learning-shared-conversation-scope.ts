import { createHash } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import type { LearningSignalInput } from '../learning-signal.types';

/** History/projectId alone never grants sharing. Only unchanged canonical
 * conversation messages in one project can ground shared project resources. */
export async function sharedConversationProject(manager: EntityManager, principalId: string, sourceIds: string[]): Promise<string | null> {
  let projectId: string | null = null;
  for (const id of sourceIds) {
    const source = await manager.findOneBy(HistorySourceEntity, { id, principalId, state: 'available' });
    const match = source?.sourceKey.match(/^message:([0-9a-f-]{36}):([0-9a-f]{64})$/i);
    if (!source || source.kind !== 'conversation' || !match || match[2] !== source.hash) return null;
    const message = await manager.findOne(MessageEntity, { where: { id: match[1] as never }, relations: { conversation: true } });
    if (
      !message ||
      message.actorUserId !== principalId ||
      message.contextExcluded ||
      !message.conversation?.projectId ||
      message.conversation.projectId !== source.projectId
    )
      return null;
    const hash = createHash('sha256')
      .update(JSON.stringify({ conversationId: message.conversationId, messageId: message.id, role: message.role, content: message.content }))
      .digest('hex');
    if (hash !== source.hash) return null;
    if (projectId && projectId !== message.conversation.projectId) return null;
    projectId = message.conversation.projectId;
  }
  return projectId;
}
export async function assertSharedProjectTargets(manager: EntityManager, input: LearningSignalInput, projectId: string) {
  for (const route of input.routes) {
    if (!route.targetId && route.targetType === 'skill' && route.proposedChange.action === 'create') continue;
    const target =
      route.targetType === 'agent_prompt'
        ? await manager.findOneBy(AgentEntity, { id: route.targetId as never, scopeProjectId: projectId as never })
        : route.targetType === 'agency'
          ? await manager.findOneBy(AgencyEntity, { id: route.targetId as never, projectId: projectId as never })
          : route.targetType === 'skill'
            ? await manager.findOneBy(SkillEntity, { id: route.targetId as string, originProjectId: projectId })
            : null;
    if (!target) throw new Error('LEARNING_PROJECT_TARGET_MISMATCH');
  }
}
