import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ExplorationRunnerService } from '@/server/lilka/exploration/application/services/exploration-runner.service';
import type { DecisionClientContract } from '@/server/lilka/exploration/domain/contracts/decision-client.contract';
import type { McpFacetSourceContract } from '@/server/lilka/exploration/domain/contracts/mcp-facet-source.contract';
import { DecisionExplorationEngineService } from '@/server/lilka/exploration/domain/services/decision-exploration-engine.service';
import { DossierBuilderService } from '@/server/lilka/exploration/domain/services/dossier-builder.service';
import { ExplorationStateBuilder } from '@/server/lilka/exploration/domain/services/exploration-state.builder';
import { McpFacetCompilerService } from '@/server/lilka/exploration/domain/services/mcp-facet-compiler.service';
import { ParameterSpaceCompiler } from '@/server/lilka/exploration/domain/services/parameter-space.compiler';
import { CodeIntelligenceExplorationPack } from '@/server/lilka/exploration/outbound/adapters/packs/code-intelligence-exploration.pack';
import { FilesystemExplorationPack } from '@/server/lilka/exploration/outbound/adapters/packs/filesystem-exploration.pack';
import { GitReviewExplorationPack } from '@/server/lilka/exploration/outbound/adapters/packs/git-review-exploration.pack';
import { DecisionExplorationStreamAdapter } from '@/server/lilka/messages/outbound/adapters/decision-exploration-stream.adapter';
import {
  DECISION_EXPLORE_TOOL_NAME,
  DecisionExplorationToolsProvider,
  EXPLORATION_TOOL_GROUP,
} from '@/server/lilka/tools/outbound/tools/system/exploration/decision-exploration.tools';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import type { DecisionAnswer } from '@/server/shared/types/decision-graph';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';

describe('decision_explore Tool + DecisionExplorationStreamAdapter Runtime Integration', () => {
  let workspaceDir = '';

  beforeEach(async () => {
    workspaceDir = await mkdtemp(join(tmpdir(), 'lilka-explore-rt-'));
    await mkdir(join(workspaceDir, 'src/auth'), { recursive: true });
    await writeFile(join(workspaceDir, 'src/auth/verify.ts'), 'export function verifyToken(token: string): boolean { return token.length > 10; }\n');
  });

  afterEach(async () => {
    if (workspaceDir) await rm(workspaceDir, { recursive: true, force: true });
  });

  function createRunner(seenMcpLists: string[][]) {
    const noopLogger = { debug() {}, info() {}, warn() {}, error() {} };
    const fileValidator = new FileValidationService(noopLogger as never);
    let step = 0;
    const answerRuntimeQuestion = (q: Parameters<DecisionClientContract['askMany']>[0]['questions'][number]): DecisionAnswer => {
      if (q.kind === 'noul') return { kind: 'noul', probabilityTrue: q.id === 'q_stop' ? (step >= 3 ? 0.95 : 0.1) : 0.5 };
      if (q.kind === 'score') return { kind: 'score', expected: 4, confidence: 0.9, probabilities: { '4': 0.9 } };
      const needle = q.id === 'q_tool' ? 'fs_read_files' : q.id === 'p:path' ? 'verify.ts' : '';
      const matched = needle ? (q.options.find((o) => o.description.includes(needle)) ?? q.options[0]) : q.options[0];
      return { kind: 'choice', selectedId: matched.id, confidence: 0.9 };
    };
    const fakeClient: DecisionClientContract = {
      askMany: async ({ questions }) => {
        step += 1;
        return { answers: Object.fromEntries(questions.map((q) => [q.id, answerRuntimeQuestion(q)])), durationMs: 2 };
      },
    };

    const mcpSource: McpFacetSourceContract = {
      listPermittedTools: async (names) => {
        seenMcpLists.push([...names]);
        return [];
      },
      executeTool: async () => ({}),
    };

    const engine = new DecisionExplorationEngineService(fakeClient, new ParameterSpaceCompiler(), new ExplorationStateBuilder(), new DossierBuilderService());

    const mockModelsRepo = {
      findAll: async () => [
        {
          id: 'model-jev-1',
          name: 'jev-latest',
          interactionKind: 'choice',
          contextWindow: 1_000_000,
          provider: { name: 'typesafe', baseUrl: 'https://api.typesafe.ai/v1', apiKey: 'test-key', authFields: [], configurationRequired: false },
        },
      ],
      findById: async () => null,
      findByNameWithProvider: async () => null,
    };

    return new ExplorationRunnerService(
      engine,
      new FilesystemExplorationPack(fileValidator),
      new CodeIntelligenceExplorationPack(fileValidator),
      new GitReviewExplorationPack(fileValidator),
      new McpFacetCompilerService(),
      mcpSource,
      mockModelsRepo as never,
    );
  }

  test('decision_explore enforces readOnly metadata and strictly intersects caller MCP permissions', async () => {
    const seenMcpLists: string[][] = [];
    const runner = createRunner(seenMcpLists);
    const mockAgentRepo = {
      findAgentById: async () => ({
        id: 'agent-1',
        toolCallPermissions: [{ kind: ToolCallPermissionKind.MCP, mcp: { name: 'datadog' } }],
      }),
    };

    const provider = new DecisionExplorationToolsProvider(runner, mockAgentRepo as never);
    const built = provider.build();
    const def = built[DECISION_EXPLORE_TOOL_NAME];

    expect(def).toBeDefined();
    expect(def.group).toBe(EXPLORATION_TOOL_GROUP);
    expect(def.readOnly).toBe(true);
    expect(def.persist).toBe(true);

    // Caller tries to request both 'datadog' (permitted) and 'secret-admin-mcp' (NOT permitted)
    const result = (await def.execute!(
      {
        objective: 'Find token verification function',
        domains: ['filesystem', 'mcp'],
        mcpServers: ['datadog', 'secret-admin-mcp'],
        maxSteps: 4,
      },
      undefined,
      { agentId: 'agent-1', workspacePath: workspaceDir },
    )) as Record<string, any>;

    // Privilege escalation blocked: only 'datadog' reaches McpFacetSource
    expect(seenMcpLists).toEqual([['datadog']]);
    expect(result.status).toBe('completed');
    expect(result.evidence.some((e: any) => String(e.excerpt).includes('verifyToken'))).toBe(true);
    expect(result.markdown).toContain('## Exploration Dossier');
  });

  test('DecisionExplorationStreamAdapter emits correlated MessageStreamChunk events and deterministic Markdown dossier', async () => {
    const seenMcpLists: string[][] = [];
    const runner = createRunner(seenMcpLists);
    const adapter = new DecisionExplorationStreamAdapter(runner);
    let providerNotified = false;

    const stream = adapter.generateStream({
      agent: { id: 'choice-agent', name: 'JEV Explorer' } as never,
      model: {
        id: 'model-jev-1',
        name: 'jev-latest',
        interactionKind: 'choice',
        contextWindow: 1_000_000,
        provider: { name: 'typesafe', baseUrl: 'https://api.typesafe.ai/v1', apiKey: 'test-key', authFields: [] },
      } as never,
      objective: 'Locate token verification',
      workspaceRoot: workspaceDir,
      domains: ['filesystem'],
      maxSteps: 4,
      onProviderRequest: () => {
        providerNotified = true;
      },
    });

    const chunks: MessageStreamChunk[] = [];
    let next = await stream.next();
    while (!next.done) {
      chunks.push(next.value);
      next = await stream.next();
    }
    const finalResult = next.value;

    expect(providerNotified).toBe(true);
    expect(chunks.some((c) => c.type === 'reasoning-delta')).toBe(true);
    expect(chunks.some((c) => c.type === 'tool-call' && c.toolName === 'fs_read_files')).toBe(true);
    expect(chunks.some((c) => c.type === 'tool-result' && c.toolName === 'fs_read_files')).toBe(true);
    expect(chunks.some((c) => c.type === 'tool-call' && c.toolName === 'decision_explore')).toBe(true);
    expect(chunks.some((c) => c.type === 'tool-result' && c.toolName === 'decision_explore')).toBe(true);
    expect(chunks.some((c) => c.type === 'text-delta' && c.text.includes('## Exploration Dossier'))).toBe(true);
    expect(chunks.some((c) => c.type === 'finish' && c.finishReason === 'stop')).toBe(true);
    expect(finalResult.finishReason).toBe('stop');
    expect(finalResult.text).toContain('verifyToken');
    expect((finalResult.providerMetadata as any)?.decisionExploration?.status).toBe('completed');
    expect(Array.isArray((finalResult.providerMetadata as any)?.decisionExploration?.trace)).toBe(true);
  });

  test('DecisionExplorationStreamAdapter honors persisted agent.explorationConfig defaults', async () => {
    const seenMcpLists: string[][] = [];
    const runner = createRunner(seenMcpLists);
    const adapter = new DecisionExplorationStreamAdapter(runner);

    const stream = adapter.generateStream({
      agent: {
        id: 'choice-agent-cfg',
        name: 'Configured Explorer',
        explorationConfig: {
          enabledDomains: ['filesystem'],
          beamWidth: 2,
          maxSteps: 2,
          stopConfidenceThreshold: 0.58,
          selectionStrategy: 'hybrid',
        },
      } as never,
      model: {
        id: 'model-jev-1',
        name: 'jev-latest',
        interactionKind: 'choice',
        contextWindow: 1_000_000,
        provider: { name: 'typesafe', baseUrl: 'https://api.typesafe.ai/v1', apiKey: 'test-key', authFields: [] },
      } as never,
      objective: 'Locate token verification',
      workspaceRoot: workspaceDir,
    });

    const chunks: MessageStreamChunk[] = [];
    let next = await stream.next();
    while (!next.done) {
      chunks.push(next.value);
      next = await stream.next();
    }
    const dossierCall = chunks.find((c) => c.type === 'tool-call' && c.toolName === 'decision_explore') as { input?: Record<string, unknown> } | undefined;
    expect(dossierCall?.input?.beamWidth).toBe(2);
    expect(dossierCall?.input?.selectionStrategy).toBe('hybrid');
    expect(dossierCall?.input?.domains).toEqual(['filesystem']);
  });
});
