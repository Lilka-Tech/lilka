import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource, EntitySchema } from 'typeorm';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { ConversationGenerationRunSchema } from '@/server/lilka/messages/inbound/dtos/message.dto';
import { MessagesRepositoryAdapter } from '@/server/lilka/messages/outbound/adapters/messages.repository.adapter';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';

it('reloads the actual saved graph path by generation run ID and redacts protected metadata (CSOL-19/20)', async () => {
  const mapping = new EntitySchema({
    name: 'MessageEntity',
    target: MessageEntity,
    columns: {
      id: { type: String, primary: true },
      role: { type: String },
      generationRunId: { type: String, nullable: true },
      providerMetadata: { type: 'simple-json', nullable: true },
      content: { type: 'simple-json' },
      conversationId: { type: String },
      createdAt: { type: Date },
    },
  });
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [mapping], synchronize: true }).initialize();
  try {
    const runId = randomUUID();
    const conversationId = randomUUID();
    const agentId = randomUUID();
    const messages = new MessagesRepositoryAdapter(db.getRepository(MessageEntity), { info() {} } as never);
    await db.getRepository(MessageEntity).save({
      id: randomUUID(),
      role: MessageRole.ASSISTANT,
      generationRunId: runId,
      conversationId,
      content: '',
      createdAt: new Date(),
      providerMetadata: {
        graphVersion: 1,
        graphRevision: 3,
        graphEngine: 'jev-1',
        secretPrompt: 'private instructions',
        graphPath: [
          { nodeId: 'risk', kind: 'score', answer: { kind: 'score', expected: 0.91, probabilities: { low: 0.09 }, rawToolOutput: 'secret output' } },
          { nodeId: 'risk', kind: 'route', routeId: 'high-risk' },
          { nodeId: 'notify', kind: 'tool', effect: 'success', rawToolOutput: 'secret output' },
          { nodeId: 'finish', kind: 'terminal', effect: 'completed' },
        ],
      },
    } as never);
    const row = {
      id: runId,
      conversationId,
      agentId,
      status: 'completed',
      startedAt: new Date().toISOString(),
      executorKind: 'generative',
      stepCount: 4,
      effectCount: 1,
      closedTrace: [],
      conversation: { title: 'Risk review', projectId: 'project-1' },
    };
    const runs = { findById: async () => row, findRecentByAgentId: async () => [row] };
    const service = new ConversationGenerationRunService(
      {} as never,
      runs as never,
      {} as never,
      {} as never,
      { info() {}, debug() {}, error() {} } as never,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      messages,
    );
    try {
      const first = await service.queryRunById(runId as never);
      expect(first?.graphExecution).toEqual({
        version: 1,
        revision: 3,
        engine: 'jev-1',
        path: [
          { nodeId: 'risk', kind: 'score', answer: { kind: 'score', expected: 0.91 } },
          { nodeId: 'risk', kind: 'route', routeId: 'high-risk' },
          { nodeId: 'notify', kind: 'tool', effect: 'success' },
          { nodeId: 'finish', kind: 'terminal', effect: 'completed' },
        ],
      });
      expect(ConversationGenerationRunSchema.parse(first).graphExecution?.revision).toBe(3);
      const currentAgentGraph = { revision: 4 };
      const history = await service.queryRecentByAgentId({ agentId: agentId as never, projectId: 'project-1' as never });
      expect(history[0].graphExecution?.revision).toBe(3);
      expect(history[0].graphExecution?.revision).not.toBe(currentAgentGraph.revision);
      expect(history[0].graphExecution?.path[1]?.routeId).toBe('high-risk');
      expect(JSON.stringify(history)).not.toContain('private instructions');
      expect(JSON.stringify(history)).not.toContain('secret output');
    } finally {
      service.onModuleDestroy();
    }
  } finally {
    await db.destroy();
  }
});
