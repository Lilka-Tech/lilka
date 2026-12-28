import { describe, expect, it, mock } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { jsonSchema } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import { DataSource } from 'typeorm';
import { buildAgentDuplicateInput } from '@/client/lilka/features/console/views/AgentsView/agentDuplicate.helpers';
import { ProjectLilkagentSeedService } from '@/server/lilka/agents/application/services/project-lilkagent.seed.service';
import {
  normalizeAgentCapabilityModes,
  progressiveCapabilityModes,
  resolveAgentCapabilityMode,
  resolveAgentToolUseMode,
} from '@/server/lilka/agents/domain/services/agent-capability-mode.policy';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { DEFAULT_SYSTEM_PROMPT } from '@/server/lilka/agents/outbound/seed/agent-system.prompts';
import { GLOBAL_LILKAGENT_PROMPT, GlobalDefaultAgentSeed } from '@/server/lilka/agents/outbound/seed/global-default-agent.seed';
import { A2uiMessageValidationService } from '@/server/lilka/messages/domain/services/a2ui-message-validation.service';
import { A2uiResponseStreamService } from '@/server/lilka/messages/domain/services/a2ui-response-stream.service';
import { ConversationHistoryWindowService } from '@/server/lilka/messages/domain/services/conversation-history-window.service';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';
import { AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';
import { AiStreamLogRedactorService } from '@/server/lilka/messages/outbound/services/ai-stream-log-redactor.service';
import { DotAgentsAgentCapabilityService } from '@/server/lilka/tools/application/services/dotagents-agent-capability.service';
import { WorkspaceToolsMappers } from '@/server/lilka/tools/outbound/tools/workspace-mappers';
import { LEGACY_GLOBAL_LILKAGENT_PROMPT } from '@/server/shared/constants/lilkagent.constants';
import { parseAgentMarkdown } from '@/server/shared/dotagents';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { GenerateStreamParams } from '@/server/shared/types/message-generation.type';
import { createPinoLoggerMock } from '../../../../../utils/logger.mock';

describe('tool_names & progressive dual discovery mode', () => {
  describe('agent-capability-mode.policy', () => {
    it('resolves tool_names vs progressive and normalizes legacy/unknown values to progressive', () => {
      expect(resolveAgentToolUseMode(AgentCapabilityMode.TOOL_NAMES)).toBe(AgentCapabilityMode.TOOL_NAMES);
      expect(resolveAgentToolUseMode('tool_names')).toBe(AgentCapabilityMode.TOOL_NAMES);
      expect(resolveAgentToolUseMode(AgentCapabilityMode.DISCOVERY)).toBe(AgentCapabilityMode.DISCOVERY);
      expect(resolveAgentToolUseMode('progressive')).toBe(AgentCapabilityMode.DISCOVERY);
      expect(resolveAgentToolUseMode('direct')).toBe(AgentCapabilityMode.DISCOVERY);
      expect(resolveAgentToolUseMode('unknown')).toBe(AgentCapabilityMode.DISCOVERY);
      expect(resolveAgentToolUseMode(null)).toBe(AgentCapabilityMode.DISCOVERY);
      expect(resolveAgentToolUseMode(undefined)).toBe(AgentCapabilityMode.DISCOVERY);

      // Skills and MCPs stay on classic discovery regardless of input.
      expect(resolveAgentCapabilityMode(AgentCapabilityMode.TOOL_NAMES)).toBe(AgentCapabilityMode.DISCOVERY);
      expect(resolveAgentCapabilityMode(AgentCapabilityMode.DISCOVERY)).toBe(AgentCapabilityMode.DISCOVERY);
      expect(resolveAgentCapabilityMode(null)).toBe(AgentCapabilityMode.DISCOVERY);
    });

    it('preserves progressive and tool_names in normalizeAgentCapabilityModes while normalizing legacy values and forcing skill/mcp discovery', () => {
      expect(
        normalizeAgentCapabilityModes({
          toolUseMode: AgentCapabilityMode.TOOL_NAMES,
          skillUseMode: AgentCapabilityMode.TOOL_NAMES,
          mcpUseMode: 'direct' as never,
        }),
      ).toEqual({
        toolUseMode: AgentCapabilityMode.TOOL_NAMES,
        skillUseMode: AgentCapabilityMode.DISCOVERY,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
      });

      expect(
        normalizeAgentCapabilityModes({
          toolUseMode: AgentCapabilityMode.DISCOVERY,
          skillUseMode: AgentCapabilityMode.DISCOVERY,
          mcpUseMode: AgentCapabilityMode.DISCOVERY,
        }),
      ).toEqual({
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        skillUseMode: AgentCapabilityMode.DISCOVERY,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
      });

      expect(
        normalizeAgentCapabilityModes({
          toolUseMode: 'direct' as never,
          skillUseMode: 'direct' as never,
          mcpUseMode: 'direct' as never,
        }),
      ).toEqual({
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        skillUseMode: AgentCapabilityMode.DISCOVERY,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
      });

      expect(normalizeAgentCapabilityModes({ toolUseMode: null })).toEqual({
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        skillUseMode: AgentCapabilityMode.DISCOVERY,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
      });

      // Partial update without toolUseMode must not overwrite an existing agent's toolUseMode.
      const partial = normalizeAgentCapabilityModes({ name: 'lilkagent' } as { name: string; toolUseMode?: AgentCapabilityMode | null });
      expect('toolUseMode' in partial).toBe(false);
      expect(partial.skillUseMode).toBe(AgentCapabilityMode.DISCOVERY);
      expect(partial.mcpUseMode).toBe(AgentCapabilityMode.DISCOVERY);

      expect(progressiveCapabilityModes()).toEqual({
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        skillUseMode: AgentCapabilityMode.DISCOVERY,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
      });
    });

    it('preserves tool_names across partial UpdateAgentUseCase updates that omit toolUseMode', async () => {
      const current = {
        id: 'agent-1',
        name: 'lilkagent',
        toolUseMode: AgentCapabilityMode.TOOL_NAMES,
      };
      const updateAgent = mock(async (_id: string, patch: Record<string, unknown>) => ({ ...current, ...patch }));
      const useCase = new UpdateAgentUseCase(
        createPinoLoggerMock() as never,
        {
          findAllAgents: async () => [current],
          findByProjectId: async () => [current],
          findAgentById: async () => current,
          updateAgent,
        } as never,
      );

      const updated = await useCase.execute('agent-1' as never, { injectSkillMarkdown: true } as never);
      expect(updated.toolUseMode).toBe(AgentCapabilityMode.TOOL_NAMES);
      expect('toolUseMode' in (updateAgent.mock.calls[0]?.[1] as Record<string, unknown>)).toBe(false);

      const switched = await useCase.execute('agent-1' as never, { toolUseMode: AgentCapabilityMode.DISCOVERY } as never);
      expect(switched.toolUseMode).toBe(AgentCapabilityMode.DISCOVERY);

      const legacyNormalized = await useCase.execute('agent-1' as never, { toolUseMode: 'direct' as never } as never);
      expect(legacyNormalized.toolUseMode).toBe(AgentCapabilityMode.DISCOVERY);
    });
  });

  describe('ProjectLilkagentSeedService defaults and migration', () => {
    it('creates new project lilkagent with tool_names while keeping skill/mcp as progressive', async () => {
      const database = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
      try {
        const createAgent = mock(async (payload: Record<string, unknown>) => ({ id: 'proj-lilkagent-1', ...payload }));
        const service = new ProjectLilkagentSeedService(
          createPinoLoggerMock() as never,
          { execute: async () => [] } as never,
          { execute: createAgent } as never,
          { execute: mock(async () => ({})) } as never,
          {
            execute: async (name: string, scope?: string | null) =>
              scope ? null : { id: `skill-${name}`, name, installationOrigin: 'system', originProjectId: null, originCapabilityId: null },
          } as never,
          { execute: mock(async () => ({})) } as never,
          database,
          undefined,
          { findOne: async () => ({ id: 'perm-1' }), delete: async () => undefined } as never,
        );

        await service.ensureForProject('project-1');

        expect(createAgent).toHaveBeenCalledWith(
          expect.objectContaining({
            name: 'lilkagent',
            toolUseMode: AgentCapabilityMode.TOOL_NAMES,
            skillUseMode: AgentCapabilityMode.DISCOVERY,
            mcpUseMode: AgentCapabilityMode.DISCOVERY,
          }),
          { nativeIdentityMigration: true },
        );
      } finally {
        await database.destroy();
      }
    });

    it('upgrades legacy managed project lilkagent to tool_names and preserves user choice once on current prompt version', async () => {
      const database = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
      try {
        const legacyAgent = {
          id: 'proj-lilkagent-legacy',
          name: 'lilkagent',
          systemPrompt: 'Legacy prompt\n\n2026-10-17.project-assistant.v6',
          toolUseMode: AgentCapabilityMode.DISCOVERY,
        };
        const updateLegacy = mock(async () => legacyAgent);
        const legacyService = new ProjectLilkagentSeedService(
          createPinoLoggerMock() as never,
          { execute: async () => [legacyAgent] } as never,
          { execute: mock(async () => legacyAgent) } as never,
          { execute: updateLegacy } as never,
          {
            execute: async (name: string, scope?: string | null) =>
              scope ? null : { id: `skill-${name}`, name, installationOrigin: 'system', originProjectId: null, originCapabilityId: null },
          } as never,
          { execute: mock(async () => ({})) } as never,
          database,
          undefined,
          { findOne: async () => ({ id: 'perm-1' }), delete: async () => undefined } as never,
        );

        await legacyService.ensureForProject('project-1');
        expect(updateLegacy).toHaveBeenCalledWith(
          'proj-lilkagent-legacy',
          expect.objectContaining({
            systemPrompt: DEFAULT_SYSTEM_PROMPT,
            toolUseMode: AgentCapabilityMode.TOOL_NAMES,
          }),
          { nativeIdentityMigration: true },
        );

        // Once already on current prompt version, explicit user choice (`progressive`) is preserved.
        const currentAgent = {
          id: 'proj-lilkagent-current',
          name: 'lilkagent',
          systemPrompt: DEFAULT_SYSTEM_PROMPT,
          toolUseMode: AgentCapabilityMode.DISCOVERY,
        };
        const updateCurrent = mock(async () => currentAgent);
        const currentService = new ProjectLilkagentSeedService(
          createPinoLoggerMock() as never,
          { execute: async () => [currentAgent] } as never,
          { execute: mock(async () => currentAgent) } as never,
          { execute: updateCurrent } as never,
          {
            execute: async (name: string, scope?: string | null) =>
              scope ? null : { id: `skill-${name}`, name, installationOrigin: 'system', originProjectId: null, originCapabilityId: null },
          } as never,
          { execute: mock(async () => ({})) } as never,
          database,
          undefined,
          { findOne: async () => ({ id: 'perm-1' }), delete: async () => undefined } as never,
        );

        await currentService.ensureForProject('project-1');
        expect(updateCurrent).not.toHaveBeenCalled();
      } finally {
        await database.destroy();
      }
    });
  });

  describe('GlobalDefaultAgentSeed defaults and migration', () => {
    it('creates new global lilkagent with tool_names and upgrades legacy managed global lilkagent to tool_names', async () => {
      const createAgent = mock(async (payload: Record<string, unknown>) => ({ id: 'global-new', ...payload }));
      const freshSeed = new GlobalDefaultAgentSeed({ execute: async () => [] } as never, { execute: createAgent } as never);
      await freshSeed.runBootstrap();

      expect(createAgent).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'lilkagent',
          toolUseMode: AgentCapabilityMode.TOOL_NAMES,
          skillUseMode: AgentCapabilityMode.DISCOVERY,
          mcpUseMode: AgentCapabilityMode.DISCOVERY,
        }),
        { nativeIdentityMigration: true },
      );

      const updateAgent = mock(async (_id: string, patch: Record<string, unknown>) => patch);
      const upgradeSeed = new GlobalDefaultAgentSeed(
        {
          execute: async () => [
            {
              id: 'global-legacy',
              name: 'lilkagent',
              scopeProjectId: null,
              systemPrompt: LEGACY_GLOBAL_LILKAGENT_PROMPT,
              toolUseMode: AgentCapabilityMode.DISCOVERY,
            },
          ],
        } as never,
        { execute: mock(async () => ({})) } as never,
        undefined,
        { execute: updateAgent } as never,
      );
      await upgradeSeed.runBootstrap();

      expect(updateAgent).toHaveBeenCalledWith(
        'global-legacy',
        expect.objectContaining({
          systemPrompt: GLOBAL_LILKAGENT_PROMPT,
          toolUseMode: AgentCapabilityMode.TOOL_NAMES,
        }),
        { nativeIdentityMigration: true },
      );
    });

    it('reprojects global AGENT.md tools.mode to tool_names on prompt upgrade and preserves explicit progressive choice once current', async () => {
      const tempHome = await mkdtemp(join(tmpdir(), 'lilka-global-tool-names-'));
      const previousHome = process.env.LILKA_AGENTS_HOME;
      process.env.LILKA_AGENTS_HOME = tempHome;
      try {
        const lilkagentDir = join(tempHome, 'agents', 'lilkagent');
        await mkdir(lilkagentDir, { recursive: true });
        await writeFile(
          join(lilkagentDir, 'AGENT.md'),
          [
            '---',
            'schema: 1',
            'name: lilkagent',
            'capabilities:',
            '  tools:',
            '    mode: progressive',
            '    allow:',
            '      - file_read',
            '---',
            '',
            '<!-- lilkagent-global-prompt:2026-12-22.global-companion.v3 -->',
            'Legacy global prompt',
            '',
          ].join('\n'),
          'utf8',
        );

        const seed = new GlobalDefaultAgentSeed(
          {
            execute: async () => [
              {
                id: 'global-1',
                name: 'lilkagent',
                scopeProjectId: null,
                systemPrompt: '<!-- lilkagent-global-prompt:2026-12-22.global-companion.v3 -->\nLegacy global prompt',
              },
            ],
          } as never,
          { execute: mock(async () => ({})) } as never,
          undefined,
          { execute: mock(async () => ({})) } as never,
        );
        await seed.runBootstrap();

        const upgradedDoc = parseAgentMarkdown(await readFile(join(lilkagentDir, 'AGENT.md'), 'utf8'));
        expect(upgradedDoc.frontmatter.capabilities?.tools?.mode).toBe(AgentCapabilityMode.TOOL_NAMES);

        // User explicitly switches AGENT.md back to progressive while already on current prompt version.
        await writeFile(
          join(lilkagentDir, 'AGENT.md'),
          [
            '---',
            'schema: 1',
            'name: lilkagent',
            'description: Lil K-agent — Global companion',
            'hook_pack: lilka-hooks',
            'capabilities:',
            '  tools:',
            '    mode: progressive',
            '    allow:',
            '      - file_read',
            '---',
            '',
            GLOBAL_LILKAGENT_PROMPT,
            '',
          ].join('\n'),
          'utf8',
        );

        const steadySeed = new GlobalDefaultAgentSeed(
          {
            execute: async () => [
              {
                id: 'global-1',
                name: 'lilkagent',
                scopeProjectId: null,
                description: 'Lil K-agent — Global companion',
                systemPrompt: GLOBAL_LILKAGENT_PROMPT,
              },
            ],
          } as never,
          { execute: mock(async () => ({})) } as never,
          undefined,
          { execute: mock(async () => ({})) } as never,
        );
        await steadySeed.runBootstrap();

        const preservedDoc = parseAgentMarkdown(await readFile(join(lilkagentDir, 'AGENT.md'), 'utf8'));
        expect(preservedDoc.frontmatter.capabilities?.tools?.mode).toBe(AgentCapabilityMode.DISCOVERY);
      } finally {
        if (previousHome === undefined) delete process.env.LILKA_AGENTS_HOME;
        else process.env.LILKA_AGENTS_HOME = previousHome;
        await rm(tempHome, { recursive: true, force: true });
      }
    });
  });

  describe('DotAgentsAgentCapabilityService toolUseMode configuration', () => {
    function createCapabilityFixture() {
      const createdPayloads: Record<string, unknown>[] = [];
      const updatedPayloads: Record<string, unknown>[] = [];
      const existingAgent = {
        id: 'agent-1',
        name: 'Specialist',
        description: 'Existing specialist',
        systemPrompt: 'Work cleanly',
        scopeProjectId: 'project-1',
        toolUseMode: AgentCapabilityMode.TOOL_NAMES,
        toolCallPermissions: [],
      };
      const service = new DotAgentsAgentCapabilityService(
        { get: () => undefined } as never,
        { execute: async () => [existingAgent] } as never,
        { execute: async (id: string) => (id === 'agent-1' ? existingAgent : null) } as never,
        { execute: async () => [] } as never,
        {
          execute: mock(async (payload: Record<string, unknown>) => {
            createdPayloads.push(payload);
            return { id: 'created-1', name: String(payload.name), toolCallPermissions: [] };
          }),
        } as never,
        {
          execute: mock(async (_id: string, payload: Record<string, unknown>) => {
            updatedPayloads.push(payload);
            return { id: 'agent-1', name: 'Specialist' };
          }),
        } as never,
        { execute: mock(async () => ({})) } as never,
        new WorkspaceToolsMappers(),
      );
      return {
        cap: service.build() as {
          create: (input: Record<string, unknown>, projectId: string | null) => Promise<unknown>;
          update: (projectId: string | null, input: Record<string, unknown>) => Promise<unknown>;
        },
        createdPayloads,
        updatedPayloads,
      };
    }

    it('accepts progressive and tool_names on create and update, omits when unset, and rejects invalid values', async () => {
      const { cap, createdPayloads, updatedPayloads } = createCapabilityFixture();

      await cap.create({ name: 'ModeToolNames', toolUseMode: 'tool_names' }, 'project-1');
      await cap.create({ name: 'ModeProgressive', toolUseMode: 'progressive' }, 'project-1');
      await cap.create({ name: 'ModeDefault' }, 'project-1');

      expect(createdPayloads[0].toolUseMode).toBe(AgentCapabilityMode.TOOL_NAMES);
      expect(createdPayloads[1].toolUseMode).toBe(AgentCapabilityMode.DISCOVERY);
      expect('toolUseMode' in createdPayloads[2]).toBe(false);

      await expect(cap.create({ name: 'BadMode', toolUseMode: 'direct' }, 'project-1')).rejects.toThrow(/Invalid toolUseMode/i);
      await expect(cap.create({ name: 'BadModeNum', toolUseMode: 123 }, 'project-1')).rejects.toThrow(/Invalid toolUseMode/i);
      expect(createdPayloads).toHaveLength(3);

      await cap.update('project-1', { id: 'agent-1', toolUseMode: 'tool_names' });
      await cap.update('project-1', { id: 'agent-1', toolUseMode: 'progressive' });
      await cap.update('project-1', { id: 'agent-1', description: 'Updated only description' });

      expect(updatedPayloads[0].toolUseMode).toBe(AgentCapabilityMode.TOOL_NAMES);
      expect(updatedPayloads[1].toolUseMode).toBe(AgentCapabilityMode.DISCOVERY);
      expect('toolUseMode' in updatedPayloads[2]).toBe(false);

      await expect(cap.update('project-1', { id: 'agent-1', toolUseMode: 'invalid' })).rejects.toThrow(/Invalid toolUseMode/i);
      await expect(cap.update('project-1', { id: 'agent-1', toolUseMode: null })).rejects.toThrow(/Invalid toolUseMode/i);
      expect(updatedPayloads).toHaveLength(3);
    });
  });

  describe('buildAgentDuplicateInput', () => {
    it('preserves tool_names when duplicating a tool_names agent and normalizes other modes to progressive', () => {
      const duplicatedToolNames = buildAgentDuplicateInput({
        id: 'agent-1',
        name: 'lilkagent',
        toolUseMode: AgentCapabilityMode.TOOL_NAMES,
        skillUseMode: AgentCapabilityMode.DISCOVERY,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
      });
      expect(duplicatedToolNames.toolUseMode).toBe(AgentCapabilityMode.TOOL_NAMES);
      expect(duplicatedToolNames.skillUseMode).toBe(AgentCapabilityMode.DISCOVERY);
      expect(duplicatedToolNames.mcpUseMode).toBe(AgentCapabilityMode.DISCOVERY);

      const duplicatedLegacy = buildAgentDuplicateInput({
        id: 'agent-2',
        name: 'Legacy',
        toolUseMode: 'direct',
        skillUseMode: 'direct',
        mcpUseMode: 'direct',
      });
      expect(duplicatedLegacy.toolUseMode).toBe(AgentCapabilityMode.DISCOVERY);
      expect(duplicatedLegacy.skillUseMode).toBe(AgentCapabilityMode.DISCOVERY);
      expect(duplicatedLegacy.mcpUseMode).toBe(AgentCapabilityMode.DISCOVERY);
    });
  });

  describe('AiAdapter runtime context injection', () => {
    it('routes tool_names vs progressive into buildToolSet and lilka:execution context', async () => {
      const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 4, text: 4, reasoning: 0 } };
      const manyToolNames = Array.from({ length: 24 }, (_, idx) => `tool_${String(idx).padStart(2, '0')}`);
      const toolPermissions = manyToolNames.map((name) => ({
        kind: ToolCallPermissionKind.TOOL,
        tool: { name, kind: 'system', group: { slug: 'filesystem' } },
      }));

      const runWithMode = async (toolUseMode: AgentCapabilityMode) => {
        const logger = createPinoLoggerMock();
        const builds: Array<Record<string, unknown>> = [];
        const model = new MockLanguageModelV3({
          doStream: async () => ({
            stream: new ReadableStream<LanguageModelV3StreamPart>({
              start(controller) {
                controller.enqueue({ type: 'stream-start', warnings: [] });
                controller.enqueue({ type: 'text-start', id: 'response' });
                controller.enqueue({ type: 'text-delta', id: 'response', delta: 'Done' });
                controller.enqueue({ type: 'text-end', id: 'response' });
                controller.enqueue({ type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage });
                controller.close();
              },
            }),
          }),
        });
        const proxyTools = {
          list_tools: { description: 'List tools', inputSchema: jsonSchema({ type: 'object' }), execute: async () => ({}) },
          search_tools: { description: 'Search tools', inputSchema: jsonSchema({ type: 'object' }), execute: async () => ({}) },
          execute_tools: { description: 'Execute tools', inputSchema: jsonSchema({ type: 'object' }), execute: async () => ({}) },
        };
        const adapter = new AiAdapter(
          logger as never,
          { getModelInstance: () => model, getModelInstanceAsync: async () => model } as never,
          {
            buildToolSet: (_permissions: unknown, options: Record<string, unknown>) => {
              builds.push(options);
              return proxyTools;
            },
          } as never,
          {} as never,
          {} as never,
          new AiStreamMapper(),
          new ConversationHistoryWindowService({ lilkaAiHistoryMaxMessages: 40, lilkaAiHistoryContextReserveTokens: 1024 } as never, logger as never),
          new AiStreamLogRedactorService(),
          { resolve: async () => ({ skills: [], mcpIds: [], toolPermissions }) } as never,
          {} as never,
          new A2uiResponseStreamService(new A2uiMessageValidationService()),
        );
        let snapshot: { modelInput?: { instructionContexts?: Array<{ source: string; content: string }> } } | undefined;
        const stream = adapter.generateStream({
          agent: {
            id: 'agent-1',
            name: 'lilkagent',
            systemPrompt: 'Act as Lilka.',
            toolUseMode,
            skillUseMode: AgentCapabilityMode.DISCOVERY,
            mcpUseMode: AgentCapabilityMode.DISCOVERY,
          },
          userSettings: { id: 'settings-1', defaultTemperature: 0.2, defaultTimeout: 1000 },
          parsedPrompt: [{ type: 'text', text: 'hello' }],
          history: [],
          model: { id: 'model-1', name: 'test-model' },
          onContextReady: (value: unknown) => {
            snapshot = value as typeof snapshot;
          },
        } as unknown as GenerateStreamParams);
        let next = await stream.next();
        while (!next.done) next = await stream.next();
        const executionBlock = snapshot?.modelInput?.instructionContexts?.find((block) => block.source === 'lilka:execution')?.content ?? '';
        return { buildOptions: builds[0], executionBlock };
      };

      const toolNamesRun = await runWithMode(AgentCapabilityMode.TOOL_NAMES);
      expect(toolNamesRun.buildOptions.toolUseMode).toBe(AgentCapabilityMode.TOOL_NAMES);
      expect(toolNamesRun.executionBlock).toContain('Tools (tool-names discovery): execute_tools, list_tools, search_tools');
      expect(toolNamesRun.executionBlock).toContain(
        `Available tool names (inspect description and parameters via search_tools({ names: [...] }) before calling with execute_tools): ${JSON.stringify(manyToolNames)}`,
      );

      const progressiveRun = await runWithMode(AgentCapabilityMode.DISCOVERY);
      expect(progressiveRun.buildOptions.toolUseMode).toBe(AgentCapabilityMode.DISCOVERY);
      expect(progressiveRun.executionBlock).toContain('Tools (discovery): execute_tools, list_tools, search_tools');
      expect(progressiveRun.executionBlock).not.toContain('Available tool names (inspect description');
      expect(progressiveRun.executionBlock).not.toContain('tool_00');
    });

    it('omits cross-harness delegation tools inside Line stations and includes dynamic .agents/tools/ + agency-runtime tools in Available tool names', async () => {
      const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 4, text: 4, reasoning: 0 } };
      const logger = createPinoLoggerMock();
      const model = new MockLanguageModelV3({
        doStream: async () => ({
          stream: new ReadableStream<LanguageModelV3StreamPart>({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              controller.enqueue({ type: 'text-start', id: 'response' });
              controller.enqueue({ type: 'text-delta', id: 'response', delta: 'Done' });
              controller.enqueue({ type: 'text-end', id: 'response' });
              controller.enqueue({ type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage });
              controller.close();
            },
          }),
        }),
      });
      const delegationBuildSpy = mock(async () => ({
        list_execution_targets: { description: 'targets', inputSchema: jsonSchema({ type: 'object' }), execute: async () => ({}) },
        delegate_task: { description: 'delegate', inputSchema: jsonSchema({ type: 'object' }), execute: async () => ({}) },
      }));
      const adapter = new AiAdapter(
        logger as never,
        { getModelInstance: () => model, getModelInstanceAsync: async () => model } as never,
        {
          buildToolSet: (_permissions: unknown, options: { onDiscoveryCatalogTools?: (entries: Array<{ name: string; group: string }>) => void }) => {
            options.onDiscoveryCatalogTools?.([
              { name: 'm5_status', group: 'm5-autotune' },
              { name: 'm5_autotune_context', group: 'm5-autotune' },
              { name: 'list_task_comments', group: 'agency-runtime' },
              { name: 'post_task_comment', group: 'agency-runtime' },
            ]);
            return {
              send_task: { description: 'Route', inputSchema: jsonSchema({ type: 'object' }), execute: async () => ({}) },
              list_tools: { description: 'List', inputSchema: jsonSchema({ type: 'object' }), execute: async () => ({}) },
              search_tools: { description: 'Search', inputSchema: jsonSchema({ type: 'object' }), execute: async () => ({}) },
              execute_tools: { description: 'Exec', inputSchema: jsonSchema({ type: 'object' }), execute: async () => ({}) },
            };
          },
        } as never,
        {} as never,
        {} as never,
        new AiStreamMapper(),
        new ConversationHistoryWindowService({ lilkaAiHistoryMaxMessages: 40, lilkaAiHistoryContextReserveTokens: 1024 } as never, logger as never),
        new AiStreamLogRedactorService(),
        {
          resolve: async () => ({
            skills: [],
            mcpIds: [],
            toolPermissions: [{ kind: ToolCallPermissionKind.TOOL, tool: { name: 'file_read', kind: 'system', group: { slug: 'filesystem' } } }],
          }),
        } as never,
        {} as never,
        new A2uiResponseStreamService(new A2uiMessageValidationService()),
        { get: () => ({ buildDelegationTools: delegationBuildSpy }) } as never,
      );

      let snapshot: { modelInput?: { tools?: Array<{ name: string }>; instructionContexts?: Array<{ source: string; content: string }> } } | undefined;
      const stream = adapter.generateStream({
        agent: {
          id: 'agent-planner',
          name: 'EnginePlanner',
          systemPrompt: 'Plan GPU edits.',
          toolUseMode: AgentCapabilityMode.TOOL_NAMES,
          skillUseMode: AgentCapabilityMode.DISCOVERY,
          mcpUseMode: AgentCapabilityMode.DISCOVERY,
        },
        userSettings: { id: 'settings-1', defaultTemperature: 0.2, defaultTimeout: 1000 },
        parsedPrompt: [{ type: 'text', text: 'Plan I20' }],
        history: [],
        model: { id: 'model-1', name: 'llm-inner/Qwen4-35B-A3B' },
        taskContext: { taskId: 'task-1', stepId: 'step-1', agencyId: 'agency-1' },
        onContextReady: (value: unknown) => {
          snapshot = value as typeof snapshot;
        },
      } as unknown as GenerateStreamParams);
      let next = await stream.next();
      while (!next.done) next = await stream.next();

      expect(delegationBuildSpy).not.toHaveBeenCalled();
      const toolNamesSent = (snapshot?.modelInput?.tools ?? []).map((t) => t.name).sort();
      expect(toolNamesSent).toEqual(['execute_tools', 'list_tools', 'search_tools', 'send_task']);
      const executionBlock = snapshot?.modelInput?.instructionContexts?.find((block) => block.source === 'lilka:execution')?.content ?? '';
      expect(executionBlock).toContain('group:agency-runtime');
      expect(executionBlock).toContain('group:m5-autotune');
      expect(executionBlock).toContain(
        `Available tool names (inspect description and parameters via search_tools({ names: [...] }) before calling with execute_tools): ${JSON.stringify([
          'file_read',
          'list_task_comments',
          'm5_autotune_context',
          'm5_status',
          'post_task_comment',
        ])}`,
      );
    });
  });
});
