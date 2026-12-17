// fallow-ignore-file unused-file
/**
 * Live Calibration & Primitive Benchmark CLI for System 1 Decision Exploration Models
 * (Laya local / JEV / OpenAI Decisions).
 *
 * Usage:
 *   DECISION_BASE_URL=http://127.0.0.1:8787 DECISION_MODEL=laya-local \
 *     bun run test/scripts/calibrate-decision-exploration.ts
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ExplorationDecisionModelDescriptor } from '@/server/lilka/exploration/domain/contracts/decision-client.contract';
import type { McpFacetSourceContract, McpFacetToolDescriptor } from '@/server/lilka/exploration/domain/contracts/mcp-facet-source.contract';
import { DecisionExplorationEngineService } from '@/server/lilka/exploration/domain/services/decision-exploration-engine.service';
import { DossierBuilderService } from '@/server/lilka/exploration/domain/services/dossier-builder.service';
import { ExplorationStateBuilder } from '@/server/lilka/exploration/domain/services/exploration-state.builder';
import { McpFacetCompilerService } from '@/server/lilka/exploration/domain/services/mcp-facet-compiler.service';
import { ParameterSpaceCompiler } from '@/server/lilka/exploration/domain/services/parameter-space.compiler';
import { DecisionModelHttpAdapter } from '@/server/lilka/exploration/outbound/adapters/decision-model-http.adapter';
import { CodeIntelligenceExplorationPack } from '@/server/lilka/exploration/outbound/adapters/packs/code-intelligence-exploration.pack';
import { FilesystemExplorationPack } from '@/server/lilka/exploration/outbound/adapters/packs/filesystem-exploration.pack';
import { GitReviewExplorationPack } from '@/server/lilka/exploration/outbound/adapters/packs/git-review-exploration.pack';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import type { ExplorationSelectionStrategy } from '@/server/shared/types/decision-exploration';

const BASE_URL = process.env.DECISION_BASE_URL ?? 'http://127.0.0.1:8787';
const MODEL_NAME = process.env.DECISION_MODEL ?? 'laya-local';
const CONTEXT_WINDOW = Number(process.env.DECISION_CONTEXT_WINDOW ?? 4096);
const STOP_THRESHOLD = Number(process.env.DECISION_STOP_THRESHOLD ?? 0.58);

const MODEL: ExplorationDecisionModelDescriptor = {
  id: MODEL_NAME,
  name: MODEL_NAME,
  providerName: 'calibration',
  baseUrl: BASE_URL,
  apiKey: process.env.DECISION_API_KEY ?? 'local',
  contextWindow: CONTEXT_WINDOW,
  wireFormat: 'typesafe-systemone',
};

const noopLogger = { info() {}, warn() {}, error() {}, debug() {}, trace() {}, fatal() {} } as never;

const DD_DESCRIPTORS: McpFacetToolDescriptor[] = [
  {
    mcpId: 'dd',
    mcpName: 'datadog',
    name: 'datadog_list_services',
    sourceName: 'list_services',
    description: 'List Datadog services',
    parametersSchema: { type: 'object', properties: {} },
  },
  {
    mcpId: 'dd',
    mcpName: 'datadog',
    name: 'datadog_search_logs',
    sourceName: 'search_logs',
    description: 'Search Datadog logs',
    parametersSchema: {
      type: 'object',
      properties: { query: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, limit: { type: 'integer' } },
    },
  },
  {
    mcpId: 'dd',
    mcpName: 'datadog',
    name: 'datadog_get_trace',
    sourceName: 'get_trace',
    description: 'Fetch full trace spans',
    parametersSchema: { type: 'object', properties: { trace_id: { type: 'string' } } },
  },
];

function createDatadogMockSource(ddCalls: Array<{ name: string; args: Record<string, unknown> }>): McpFacetSourceContract {
  const responses: Record<string, unknown> = {
    datadog_list_services: [{ name: 'checkout-api' }, { name: 'billing-worker' }],
    datadog_search_logs: [
      {
        id: 'log-1',
        attributes: {
          service: 'checkout-api',
          env: 'prod',
          status: 'error',
          trace_id: 'tr-998877',
          message: 'RedisLockTimeout in lock.ts:44',
        },
      },
    ],
  };
  const fallbackTrace = [{ trace_id: 'tr-998877', service: 'checkout-api', error_type: 'RedisLockTimeout', message: 'Expired lock on checkout' }];
  return {
    listPermittedTools: async () => DD_DESCRIPTORS,
    executeTool: async (name, args) => {
      ddCalls.push({ name, args });
      return responses[name] ?? fallbackTrace;
    },
  };
}

function populateWideWorkspace(wideDir: string): void {
  for (let i = 0; i < 210; i += 1) {
    const isTarget = i === 137;
    const content = isTarget
      ? 'export function verifyWebhookSignature(sig: string) { try { return sig.length > 0; } catch {} }\n'
      : `export const helper_${i} = ${i};\n`;
    writeFileSync(join(wideDir, isTarget ? 'webhook-auth.ts' : `module_${String(i).padStart(3, '0')}.ts`), content);
  }
}

async function runWideWorkspaceScenario(
  engine: DecisionExplorationEngineService,
  fsPack: FilesystemExplorationPack,
  codePack: CodeIntelligenceExplorationPack,
): Promise<void> {
  const wideDir = mkdtempSync(join(tmpdir(), 'lilka-calib-wide-'));
  try {
    populateWideWorkspace(wideDir);
    const strategies: ExplorationSelectionStrategy[] = ['choice', 'hybrid'];
    for (const strategy of strategies) {
      const dossier = await engine.run({
        objective: 'Find empty catch blocks and inspect webhook-auth.ts',
        model: MODEL,
        packs: [fsPack, codePack],
        workspaceRoot: wideDir,
        beamWidth: 2,
        selectionStrategy: strategy,
        budget: { maxSteps: 4, stopConfidenceThreshold: STOP_THRESHOLD },
      });
      console.log(
        `[Wide-210 | strategy=${strategy}] status=${dossier.status} stop=${dossier.stopReason} steps=${dossier.metrics.steps} probes=${dossier.metrics.toolExecutions} ev=${dossier.evidence.length} ms=${dossier.metrics.durationMs}`,
      );
    }
  } finally {
    rmSync(wideDir, { recursive: true, force: true });
  }
}

async function runDatadogPivotScenario(engine: DecisionExplorationEngineService, gitPack: GitReviewExplorationPack): Promise<void> {
  const ddCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const mcpPack = new McpFacetCompilerService().buildPack(createDatadogMockSource(ddCalls), DD_DESCRIPTORS);
  const ddDossier = await engine.run({
    objective: 'Investigate checkout-api error logs and failing trace in Datadog prod',
    model: MODEL,
    packs: [mcpPack, gitPack],
    permittedMcpNames: ['datadog'],
    hints: { services: ['checkout-api'], envs: ['prod'] },
    beamWidth: 2,
    selectionStrategy: 'choice',
    budget: { maxSteps: 5, stopConfidenceThreshold: STOP_THRESHOLD },
  });
  const logCalls = ddCalls.filter((c) => c.name === 'datadog_search_logs');
  console.log(
    `[Datadog-Pivot] status=${ddDossier.status} stop=${ddDossier.stopReason} steps=${ddDossier.metrics.steps} dd_search_logs_calls=${logCalls.length} total_dd_calls=${ddCalls.length} ms=${ddDossier.metrics.durationMs}`,
  );
}

async function runCalibration() {
  const client = new DecisionModelHttpAdapter();
  const engine = new DecisionExplorationEngineService(client, new ParameterSpaceCompiler(), new ExplorationStateBuilder(), new DossierBuilderService());
  const fileValidator = new FileValidationService(noopLogger);
  const fsPack = new FilesystemExplorationPack(fileValidator);
  const codePack = new CodeIntelligenceExplorationPack(fileValidator);
  const gitPack = new GitReviewExplorationPack(fileValidator);

  await runWideWorkspaceScenario(engine, fsPack, codePack);
  await runDatadogPivotScenario(engine, gitPack);
}

runCalibration().catch((err) => {
  console.error('Calibration failed:', err);
  process.exit(1);
});
