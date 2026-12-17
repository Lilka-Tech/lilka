import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DecisionClientContract, ExplorationDecisionModelDescriptor } from '@/server/lilka/exploration/domain/contracts/decision-client.contract';
import type { McpFacetSourceContract, McpFacetToolDescriptor } from '@/server/lilka/exploration/domain/contracts/mcp-facet-source.contract';
import { DecisionExplorationEngineService } from '@/server/lilka/exploration/domain/services/decision-exploration-engine.service';
import { DossierBuilderService } from '@/server/lilka/exploration/domain/services/dossier-builder.service';
import { ExplorationStateBuilder } from '@/server/lilka/exploration/domain/services/exploration-state.builder';
import { McpFacetCompilerService } from '@/server/lilka/exploration/domain/services/mcp-facet-compiler.service';
import { ParameterSpaceCompiler } from '@/server/lilka/exploration/domain/services/parameter-space.compiler';
import { CodeIntelligenceExplorationPack } from '@/server/lilka/exploration/outbound/adapters/packs/code-intelligence-exploration.pack';
import { FilesystemExplorationPack } from '@/server/lilka/exploration/outbound/adapters/packs/filesystem-exploration.pack';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import type { DecisionAnswer } from '@/server/shared/types/decision-graph';

const fakeModel: ExplorationDecisionModelDescriptor = {
  id: 'jev-test',
  name: 'jev-latest',
  providerName: 'typesafe',
  baseUrl: 'https://api.typesafe.ai/v1',
  contextWindow: 1_000_000,
};

describe('Datadog MCP -> Local Codebase Cross-Pack Pivot Integration', () => {
  let repoDir = '';

  beforeEach(async () => {
    repoDir = await mkdtemp(join(tmpdir(), 'lilka-dd-pivot-'));
    await mkdir(join(repoDir, 'src/payments'), { recursive: true });
    await writeFile(
      join(repoDir, 'src/payments/checkout.ts'),
      [
        'export async function finalizePayment(cartId: string): Promise<string> {',
        '  // Intentional bug: missing retry on GatewayTimeoutError',
        '  if (!cartId) throw new Error("GatewayTimeoutError");',
        '  return `paid:${cartId}`;',
        '}',
        '',
      ].join('\n'),
    );
  });

  afterEach(async () => {
    if (repoDir) await rm(repoDir, { recursive: true, force: true });
  });

  test('discovers Datadog service catalog, searches error logs, fetches trace, and pivots into local code file from stack frame', async () => {
    const ddCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
    const ddDescriptors: McpFacetToolDescriptor[] = [
      {
        mcpId: 'mcp-dd',
        mcpName: 'datadog',
        name: 'datadog_list_services',
        sourceName: 'list_services',
        description: 'List services',
        parametersSchema: { type: 'object', properties: {} },
      },
      {
        mcpId: 'mcp-dd',
        mcpName: 'datadog',
        name: 'datadog_search_logs',
        sourceName: 'search_logs',
        description: 'Search logs',
        parametersSchema: {
          type: 'object',
          properties: { query: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, limit: { type: 'integer' } },
          required: ['query'],
        },
      },
      {
        mcpId: 'mcp-dd',
        mcpName: 'datadog',
        name: 'datadog_get_trace',
        sourceName: 'get_trace',
        description: 'Get trace detail',
        parametersSchema: { type: 'object', properties: { trace_id: { type: 'string' } }, required: ['trace_id'] },
      },
    ];

    const ddSource: McpFacetSourceContract = {
      listPermittedTools: async () => ddDescriptors,
      executeTool: async (name, args) => {
        ddCalls.push({ name, args });
        if (name === 'datadog_list_services') {
          return { services: [{ name: 'checkout-service' }, { name: 'catalog-service' }] };
        }
        if (name === 'datadog_search_logs') {
          return {
            logs: [
              {
                id: 'log-500',
                attributes: {
                  service: 'checkout-service',
                  env: 'prod',
                  status: 'error',
                  trace_id: 'trc_checkout_991122',
                  message: 'GatewayTimeoutError at finalizePayment (src/payments/checkout.ts:3:21)',
                  attributes: { 'error.kind': 'GatewayTimeoutError' },
                },
              },
            ],
          };
        }
        if (name === 'datadog_get_trace') {
          return {
            spans: [
              {
                id: 'span-1',
                service: 'checkout-service',
                trace_id: 'trc_checkout_991122',
                resource_name: 'POST /api/v1/checkout',
                status: 'error',
                message: 'Upstream timeout inside finalizePayment (src/payments/checkout.ts:3:21)',
              },
            ],
          };
        }
        return {};
      },
    };

    const noopLogger = { debug() {}, info() {}, warn() {}, error() {} };
    const fileValidator = new FileValidationService(noopLogger as never);
    const mcpCompiler = new McpFacetCompilerService();
    const mcpPack = mcpCompiler.buildPack(ddSource, ddDescriptors);
    const fsPack = new FilesystemExplorationPack(fileValidator);
    const codePack = new CodeIntelligenceExplorationPack(fileValidator);

    const sequence = ['dd_search_logs', 'dd_get_trace', 'code_extract_symbols', 'code_read_symbol'];
    let stepCursor = 0;

    const paramMatchers: Record<string, (o: { id: string; description: string }) => boolean> = {
      'p:service': (o) => o.description.includes('checkout-service'),
      'p:env': (o) => o.description.includes('prod'),
      'p:status': (o) => o.description.startsWith('error'),
      'p:focus': (o) => o.id === '__skip__',
      'p:traceId': (o) => o.description.includes('trc_checkout_991122'),
      'p:path': (o) => o.description.includes('src/payments/checkout.ts'),
      'p:symbolRef': (o) => o.description.includes('finalizePayment'),
    };

    const answerChoice = (q: Extract<Parameters<DecisionClientContract['askMany']>[0]['questions'][number], { kind: 'choice' }>): DecisionAnswer => {
      if (q.id === 'q_tool') {
        const desired = sequence[stepCursor++];
        const match = desired ? q.options.find((opt) => opt.description.includes(desired)) : q.options.find((opt) => opt.id === 'finish_exploration');
        return { kind: 'choice', selectedId: (match ?? q.options[0]).id, confidence: 0.93 };
      }
      const matcher = paramMatchers[q.id];
      const matched = matcher ? (q.options.find(matcher) ?? q.options.find((o) => o.id === '__skip__') ?? q.options[0]) : q.options[0];
      return { kind: 'choice', selectedId: matched.id, confidence: matcher ? 0.95 : 0.8 };
    };

    const oracle: DecisionClientContract = {
      askMany: async ({ questions }) => {
        const shouldStopNow = stepCursor >= sequence.length;
        const answers: Record<string, DecisionAnswer> = {};
        for (const q of questions) {
          if (q.kind === 'score') answers[q.id] = { kind: 'score', expected: 4, confidence: 0.95, probabilities: { '4': 0.95 } };
          else if (q.kind === 'noul') answers[q.id] = { kind: 'noul', probabilityTrue: q.id === 'q_stop' ? (shouldStopNow ? 0.96 : 0.1) : 0.8 };
          else answers[q.id] = answerChoice(q);
        }
        return { answers, durationMs: 2 };
      },
    };

    const engine = new DecisionExplorationEngineService(oracle, new ParameterSpaceCompiler(), new ExplorationStateBuilder(), new DossierBuilderService());

    const dossier = await engine.run({
      objective: 'Investigate checkout-service production 500 errors in Datadog and locate the failing function in code',
      model: fakeModel,
      packs: [mcpPack, fsPack, codePack],
      workspaceRoot: repoDir,
      permittedMcpNames: ['datadog'],
      budget: { maxSteps: 8, maxProviderCalls: 20 },
    });

    expect(dossier.status).toBe('completed');
    // Verify Datadog query compiled deterministically in canonical sorted clause order
    const logSearchCall = ddCalls.find((c) => c.name === 'datadog_search_logs');
    expect(logSearchCall?.args.query).toBe('env:prod service:checkout-service status:error');
    // Verify trace fetch happened using trace_id harvested from logs
    const traceCall = ddCalls.find((c) => c.name === 'datadog_get_trace');
    expect(traceCall?.args.trace_id).toBe('trc_checkout_991122');
    // Verify cross-pack pivot read the exact local function body referenced by the Datadog stack trace!
    const codeEvidence = dossier.evidence.find((e) => e.toolId === 'code_read_symbol');
    expect(codeEvidence?.excerpt).toContain('missing retry on GatewayTimeoutError');
    expect(codeEvidence?.citations[0]?.ref).toBe('src/payments/checkout.ts');
  });
});
