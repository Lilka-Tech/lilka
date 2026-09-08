import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationGenerationRunEntity } from '@/server/lilka/messages/domain/entities/conversation-generation-run.entity';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import { SystemBehaviorService } from './system-behavior.service';

@Injectable()
export class ActivityMessageService {
  private readonly entries = new Map<string, { at: number; text: string | null; pending?: Promise<string | null> }>();
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly behaviors: SystemBehaviorService,
    private readonly ai: AiPort,
  ) {}

  async generate(runId: string): Promise<{ text: string | null; runId: string }> {
    const run = await this.db.getRepository(ConversationGenerationRunEntity).findOne({ where: { id: runId as never }, relations: { conversation: true } });
    if (!run || !['pending', 'running'].includes(run.status) || !run.conversation?.projectId) return { text: null, runId };
    const behavior = await this.behaviors.resolve('streaming-status', run.conversation.projectId);
    if (!behavior.enabled || behavior.mode !== 'agent' || !behavior.agentId) return { text: null, runId };
    const old = this.entries.get(runId);
    if (old && Date.now() - old.at < 15_000) {
      const text = await (old.pending ?? old.text);
      const current = await this.db.getRepository(ConversationGenerationRunEntity).findOneBy({ id: runId as never });
      return { text: current && ['pending', 'running'].includes(current.status) ? text : null, runId };
    }
    for (const [key, value] of this.entries) if (Date.now() - value.at > 300_000) this.entries.delete(key);
    if (this.entries.size >= 200) this.entries.delete(this.entries.keys().next().value!);
    const entry: { at: number; text: string | null; pending?: Promise<string | null> } = { at: Date.now(), text: null };
    this.entries.set(runId, entry);
    entry.pending = this.call(behavior.agentId, behavior.prompts.prompt).catch(() => null);
    entry.text = await entry.pending;
    delete entry.pending;
    const current = await this.db.getRepository(ConversationGenerationRunEntity).findOneBy({ id: runId as never });
    return { text: current && ['pending', 'running'].includes(current.status) ? entry.text : null, runId };
  }

  private async call(agentId: string, prompt: string): Promise<string | null> {
    const agent = await this.db.getRepository(AgentEntity).findOne({ where: { id: agentId as never }, relations: { model: { provider: true } } });
    const model = agent?.model;
    if (!model?.provider) return null;
    const instance = await this.ai.getModelInstanceAsync({
      name: model.name,
      provider: {
        name: model.provider.name,
        apiKey: model.provider.apiKey ?? '',
        baseUrl: model.provider.baseUrl ?? '',
        authFields: (model.provider.authFields ?? []) as AiModelConfig['provider']['authFields'],
      },
    });
    const { generateText } = await loadAiRuntime();
    // Deliberately no tools, memories, triggers, conversation creation or recursive compaction.
    const result = await generateText({
      model: instance,
      system: prompt,
      prompt: 'Observed state: the conversation execution is active. No more detailed progress has been confirmed. Language: Portuguese.',
      maxOutputTokens: 80,
      abortSignal: AbortSignal.timeout(5000),
      maxRetries: 0,
    });
    const text = result.text
      .replace(/<[^>]*>/g, '')
      .replace(/[\r\n]+/g, ' ')
      .trim();
    return text.length > 0 && text.length <= 160 ? text : null;
  }
}
