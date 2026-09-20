import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ConversationProcessingService } from '@/server/lilka/agencies/application/services/conversation-processing.service';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { WORKSPACE_TOOL_GROUP } from '../../../domain/types/tool.types';
import { ToolRegistryAdapter } from '../../adapters/tool-registry.adapter';
import { registerTools } from '../register-tool';

@Injectable()
export class ConversationProcessingTools {
  constructor(
    private readonly registry: ToolRegistryAdapter,
    private readonly processing: ConversationProcessingService,
    @InjectDataSource() private readonly db: DataSource,
  ) {}
  registerAll(): void {
    registerTools(this.registry, [
      {
        name: 'process_conversation',
        group: WORKSPACE_TOOL_GROUP,
        readOnly: false,
        description:
          'Process the immutable conversation source of this agency task using its editable conversation-processing policy. Calls only the configured decision engine and, for enabled durable routes, the explicitly linked generative proposal writer. Records independent events and routes; durable changes require configured review or authorization. Never selects a different conversation, project, destination or engine from analyzed content.',
        parametersSchema: { type: 'object', properties: {}, additionalProperties: false },
        execute: async (input: { __activeTaskId?: string }, abortSignal, scope) => {
          if (!input.__activeTaskId || !scope?.projectId || !scope.agentId) throw new Error('Conversation processing requires an authorized agency task');
          const task = await this.db.getRepository(TaskEntity).findOneByOrFail({ id: input.__activeTaskId });
          const conversationId = task.triggerExecution?.source.conversationId;
          if (!task.agencyId || !conversationId || task.projectId !== scope.projectId)
            throw new Error('This task has no authorized immutable conversation source');
          return this.processing.run({ agencyId: task.agencyId, conversationId, projectId: scope.projectId, automatic: true, abortSignal });
        },
      },
    ]);
  }
}
