import { describe, expect, it } from 'bun:test';
import { SubagentExecutorAdapter } from '@/server/lilka/messages/outbound/adapters/subagent-executor.adapter';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { SUBAGENT_TOOL_NAMES } from '@/server/shared/types/message-generation.type';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('SubagentExecutorAdapter', () => {
  const mockAiPort = { getModelInstance: () => ({}) } as any;
  const mockToolSetBuilder = {
    buildToolSet: () => ({}),
  } as any;
  const mockUserSettings = {
    defaultTemperature: 0.7,
    defaultMaxTokens: 1000,
    defaultTopP: 1,
    defaultPresencePenalty: 0,
    defaultFrequencyPenalty: 0,
    defaultTimeout: 30000,
  } as any;
  const mockProgressiveInstructions = {
    queryToolInstructions: async () => 'progressive tool instructions',
    querySkillInstructions: async () => 'progressive skill instructions',
  } as any;

  const mockBindingResolver = {
    resolve: async () => ({
      skills: [{ id: 'skill-1', name: 'Repo implementation workflow', description: 'Use for scoped repo edits.', files: [{ path: 'SKILL.md' }] }],
      mcpIds: [],
      toolPermissions: [],
    }),
  } as any;

  const createService = () =>
    new SubagentExecutorAdapter(createPinoLoggerMock() as any, mockAiPort, mockToolSetBuilder, mockProgressiveInstructions, mockBindingResolver);

  it('uses the authoritative execution project instead of the agent ownership project', async () => {
    let received: any;
    const builder = {
      buildToolSet: async (_permissions: any, options: any) => {
        received = options;
        return {};
      },
    };
    const service = new SubagentExecutorAdapter(createPinoLoggerMock() as any, mockAiPort, builder as any, mockProgressiveInstructions, mockBindingResolver);
    await (service as any).buildToolsForDepth(
      { id: 'parent', scopeProjectId: 'owner-project' },
      {},
      mockUserSettings,
      1,
      'worker',
      { toolPermissions: [], skills: [] },
      undefined,
      undefined,
      { projectId: 'active-project', conversationId: 'active-conversation' },
    );
    expect(received.projectId).toBe('active-project');
    expect(received.conversationId).toBe('active-conversation');
  });

  it('does not invent an active project from ownership when execution has no project', async () => {
    let received: any;
    const builder = {
      buildToolSet: async (_permissions: any, options: any) => {
        received = options;
        return {};
      },
    };
    const service = new SubagentExecutorAdapter(createPinoLoggerMock() as any, mockAiPort, builder as any, mockProgressiveInstructions, mockBindingResolver);
    await (service as any).buildToolsForDepth(
      { id: 'parent', scopeProjectId: 'owner-project' },
      {},
      mockUserSettings,
      1,
      'worker',
      { toolPermissions: [], skills: [] },
      undefined,
      undefined,
      { projectId: null },
    );
    expect(received.projectId).toBeUndefined();
  });

  it('omits conversation tools without authoritative context while preserving unrelated permissions', async () => {
    let received: any;
    const builder = {
      buildToolSet: async (permissions: any) => {
        received = permissions;
        return {};
      },
    };
    const service = new SubagentExecutorAdapter(createPinoLoggerMock() as any, mockAiPort, builder as any, mockProgressiveInstructions, mockBindingResolver);
    const permissions = ['search_conversations', 'read_conversation_messages', 'rename_current_conversation', 'other_tool'].map((name) => ({ tool: { name } }));
    await (service as any).buildToolsForDepth(
      { id: 'parent' },
      {},
      mockUserSettings,
      1,
      'worker',
      { toolPermissions: permissions, skills: [] },
      undefined,
      undefined,
      { projectId: null },
    );
    expect(received.map((p: any) => p.tool.name)).toEqual(['other_tool']);
    await (service as any).buildToolsForDepth(
      { id: 'parent' },
      {},
      mockUserSettings,
      1,
      'worker',
      { toolPermissions: permissions, skills: [] },
      undefined,
      undefined,
      { projectId: 'active-project' },
    );
    expect(received.map((p: any) => p.tool.name)).toEqual(['search_conversations', 'read_conversation_messages', 'other_tool']);
  });

  it('preserves authoritative context through nested discovery and direct delegation', async () => {
    const service = createService();
    const seen: any[] = [];
    // biome-ignore lint/correctness/useYield: The stream fixture intentionally completes or fails before emitting any chunks.
    (service as any).executeSubagentStream = async function* (params: any) {
      seen.push(params);
      return { text: 'done' };
    };
    // biome-ignore lint/correctness/useYield: The stream fixture intentionally completes or fails before emitting any chunks.
    (service as any).executeTeamStream = async function* (params: any) {
      seen.push(params);
      return { text: 'done' };
    };
    const context = { projectId: 'active-project', conversationId: 'active-conversation' };
    const discovery = (service as any).buildSubagentDiscovery({ id: 'parent' }, {}, mockUserSettings, 1, undefined, undefined, context);
    for (const name of ['spawn_subagent', 'spawn_subagent_team']) {
      const args = { prompt: 'read history', systemPrompt: 'scoped', objective: 'history', suggestedTasks: ['read'], leaderSystemPrompt: 'scoped' };
      await discovery.executeSubagent(name, args);
      const stream = (service as any).handleSubagentToolCall(name, args, {}, {}, mockUserSettings, 'child', 1, undefined, context);
      for await (const _event of stream) {
      }
    }
    expect(seen).toHaveLength(4);
    expect(seen.every((params) => params.executionContext === context)).toBe(true);
  });

  it('reports an explicit failure when tool steps end without a final result', async () => {
    const service = createService();
    const result = {
      fullStream: (async function* () {
        yield { type: 'finish', finishReason: 'tool-calls' };
      })(),
    };
    const stream = (service as any).processStream(result, 'child', 1, {}, {}, mockUserSettings);
    const event = await stream.next();
    expect(event.value.type).toBe('subagent-error');
    expect(event.value.error).toContain('without a final result');
    const completed = await stream.next();
    expect(completed.done).toBe(true);
    expect(completed.value.text).toContain('Error:');
  });

  describe('static properties', () => {
    it('has MAX_DEPTH of 3', () => {
      expect(SubagentExecutorAdapter.MAX_DEPTH).toBe(3);
    });

    it('exposes SUBAGENT_TOOL_NAMES from shared constant', () => {
      expect([...SUBAGENT_TOOL_NAMES]).toEqual(['spawn_subagent', 'spawn_subagent_team', 'submit_result']);
    });
  });

  describe('executeSubagentStream', () => {
    it('yields subagent-error when depth exceeds MAX_DEPTH', async () => {
      const service = createService();
      const parentAgent = {
        id: 'parent-1',
        model: { id: 'model-1', name: 'test', provider: { name: 'openai', apiKey: 'key' } },
        toolPermissions: [],
      } as any;

      const stream = service.executeSubagentStream({
        parentAgent,
        model: parentAgent.model,
        prompt: 'test',
        systemPrompt: 'You are a test assistant',
        depth: 3,
        userSettings: mockUserSettings,
      });

      const events: any[] = [];
      for await (const event of stream) {
        events.push(event);
      }

      expect(events).toHaveLength(1);
      expect(events[0].type).toBe('subagent-error');
      expect(events[0].error).toContain('Maximum subagent depth');
    });

    it('yields subagent-start as first event when depth is valid', async () => {
      const service = createService();
      const parentAgent = {
        id: 'parent-1',
        name: 'ResearcherAgent',
        model: { id: 'model-1', name: 'test', provider: { name: 'openai', apiKey: 'key' } },
        toolPermissions: [],
        systemPrompt: 'You are a researcher',
      } as any;

      const stream = service.executeSubagentStream({
        parentAgent,
        model: parentAgent.model,
        prompt: 'test task',
        systemPrompt: 'You are a researcher',
        depth: 0,
        userSettings: mockUserSettings,
      });

      const first = await stream.next();
      expect(first.done).toBe(false);
      expect(first.value).toMatchObject({
        type: 'subagent-start',
        depth: 0,
        role: 'You are a researcher',
      });
      expect((first.value as any).subagentId).toBeDefined();

      // Clean up - the stream will fail at streamText since model is mocked
      // This is expected in unit tests
      try {
        await stream.return({ text: '' } as any);
      } catch {
        // Expected
      }
    });
  });

  describe('buildSystemPrompt', () => {
    it('keeps directly attached skill instructions out of the delegated agent system prompt', async () => {
      const mockBindingResolverWithCapabilities = {
        resolve: async () => ({
          skills: [
            {
              id: 'skill-1',
              name: 'Research',
              description: 'Deep research workflows',
              files: [
                { path: 'SKILL.md', content: '# Research procedure\nUse primary sources.' },
                { path: 'references/notes.md', content: 'DO NOT INJECT SUBAGENT SUPPORT FILE' },
              ],
            },
          ],
          mcpIds: [],
          toolPermissions: [
            { kind: 'tool', tool: { name: 'file_read', description: 'Read files' } },
            { kind: 'mcp', mcp: { name: 'server-1', tools: [{ name: 'mcp-tool-1', description: 'MCP tool 1' }] } },
          ],
        }),
      };
      const service = new SubagentExecutorAdapter(
        createPinoLoggerMock() as any,
        mockAiPort,
        mockToolSetBuilder,
        mockProgressiveInstructions,
        mockBindingResolverWithCapabilities as any,
      );

      const systemPrompt = await (service as any).buildSystemPrompt(
        'You are a delegated agent.',
        {
          id: 'agent-1',
          toolUseMode: AgentCapabilityMode.DIRECT,
          skillUseMode: AgentCapabilityMode.DIRECT,
          mcpUseMode: AgentCapabilityMode.DIRECT,
        },
        await mockBindingResolverWithCapabilities.resolve(),
      );

      expect(systemPrompt).toContain('You are a delegated agent.');
      expect(systemPrompt).not.toContain('Skills disponíveis neste agente:');
      expect(systemPrompt).not.toContain('# Research procedure\nUse primary sources.');
      expect(systemPrompt).not.toContain('Ferramentas operacionais disponíveis:');
      expect(systemPrompt).not.toContain('### file_read');
      expect(systemPrompt).not.toContain('Servidores MCP disponíveis:');
      expect(systemPrompt).not.toContain('### MCP: server-1');
    });
  });

  // buildTools tests moved to tool-set-builder.service.test.ts
});
