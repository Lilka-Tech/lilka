import { describe, expect, it } from 'bun:test';
import { ActivityMessageService } from '@/server/lilka/system-behaviors/application/services/activity-message.service';
import { ImprovementTools } from '@/server/lilka/tools/outbound/tools/lilka/improvement.tools';

describe('auxiliary execution boundaries', () => {
  it('coalesces activity inference and discards answers after run cancellation', async () => {
    let status = 'running';
    let finish!: (text: string) => void;
    let calls = 0;
    const repository = { findOne: async () => ({ status, conversation: { projectId: 'p' } }), findOneBy: async () => ({ status }) };
    const service = new ActivityMessageService(
      { getRepository: () => repository } as never,
      { resolve: async () => ({ enabled: true, mode: 'agent', agentId: 'a', prompts: { prompt: 'custom', modelId: 'm1' } }) } as never,
      {} as never,
    );
    (service as any).call = async () => {
      calls++;
      return new Promise<string>((resolve) => {
        finish = resolve;
      });
    };
    const one = service.generate('run');
    const two = service.generate('run');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toBe(1);
    status = 'cancelled';
    finish('Ainda trabalhando');
    expect((await one).text).toBeNull();
    expect((await two).text).toBeNull();
    expect((await service.generate('run')).text).toBeNull();
    expect(calls).toBe(1);
  });
  it('fixed activity mode performs no auxiliary inference', async () => {
    const repository = { findOne: async () => ({ status: 'running', conversation: { projectId: 'p' } }) };
    const service = new ActivityMessageService(
      { getRepository: () => repository } as never,
      { resolve: async () => ({ enabled: true, mode: 'fixed' }) } as never,
      {} as never,
    );
    (service as any).call = () => {
      throw new Error('must not call');
    };
    expect((await service.generate('run')).text).toBeNull();
  });
  it('compression tool requires server execution scope and updates the agent-less setting', async () => {
    const tools = new Map<string, any>();
    const mutations: any[] = [];
    new ImprovementTools(
      { register: (name: string, tool: any) => tools.set(name, tool) } as never,
      {} as never,
      {
        resolve: async () => ({ prompts: { systemPrompt: 'old' }, promptRevision: 'r1' }),
        update: async (value: any) => {
          mutations.push(value);
          return { promptRevision: 'r2' };
        },
      } as never,
    ).registerAll();
    const tool = tools.get('update_compression_prompt');
    const input = { prompt: 'new', expectedRevision: 'r1', reason: 'verified continuity failure' };
    await expect(tool.execute(input)).rejects.toThrow('Permission denied');
    const result = await tool.execute(input, undefined, { projectId: 'p', agentId: 'reviewer' });
    expect(result.updated).toBe(true);
    expect(mutations).toHaveLength(1);
    expect(mutations[0].projectId).toBe('p');
    expect(mutations[0].prompts.systemPrompt).toBe('new');
    expect(mutations[0].expectedRevision).toBe('r1');
    expect(tool.parametersSchema.properties.projectId).toBeUndefined();
  });
});
