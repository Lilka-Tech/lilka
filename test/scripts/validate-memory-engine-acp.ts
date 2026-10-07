import 'reflect-metadata';
import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import {
  MEMORY_EXTRACT_STEP_DESCRIPTION,
  MEMORY_NOTIFICATION_STEP_DESCRIPTION,
  MEMORY_REVIEW_STEP_DESCRIPTION,
} from '@/server/lilka/agencies/outbound/seed/system-agencies.seed';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT } from '@/server/lilka/agents/outbound/seed/memory-manager-agent.prompt';
import { MemoryEngineIsolatedEvaluatorService } from '@/server/lilka/improvements/domain/services/memory-engine-isolated-evaluator.service';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { createLilkaSqliteDataSource } from '../shared/lilka-sqlite-test-db';
import { MemoryEngineAcpValidationClient } from './lib/memory-engine-acp-client';

const providerName = process.argv[2] ?? 'Cursor';
const outputPath = resolve(process.argv[3] ?? 'temp/memory-engine-acp-auto-validation.json');
const scopeNames = (process.argv[4] ?? 'user,project').split(',');
if (scopeNames.some((scope) => scope !== 'user' && scope !== 'project')) throw new Error('Expected user/project scopes');
const local = new Database(process.env.LILKA_VALIDATION_SOURCE_DB ?? `${homedir()}/.lilka/lilka.db`, { readonly: true });
const configured = local.query('SELECT command,args,envData FROM acp_provider_entity WHERE name=?').get(providerName) as {
  command: string;
  args: string | null;
  envData: string | null;
} | null;
local.close();
if (!configured) throw new Error('ACP provider not configured');
const results: Record<string, unknown>[] = [];
for (const scope of scopeNames) {
  const db = await createLilkaSqliteDataSource().initialize();
  const client = new MemoryEngineAcpValidationClient({
    command: configured.command,
    args: configured.args?.split(',') ?? [],
    envData: configured.envData ? JSON.parse(configured.envData) : undefined,
  });
  const rawOutputs: Array<{ stage: string; text: string; inputPromptDigest: string }> = [];
  const started = Date.now();
  try {
    await client.initialize();
    const provider = await db.getRepository(ProviderEntity).save({ name: 'isolated-acp-auto', baseUrl: '' });
    const model = await db.getRepository(ModelEntity).save({ name: 'auto', provider, interactionKind: 'generative' });
    const project = await db.getRepository(ProjectEntity).save({ name: 'Synthetic memory engine validation' });
    const agency = await db
      .getRepository(AgencyEntity)
      .save({ name: 'Isolated extraction', description: 'Canonical synthetic extraction graph', projectId: scope === 'project' ? project.id : null });
    const agent = await db.getRepository(AgentEntity).save({ name: 'Synthetic curator', systemPrompt: OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT, model });
    const final = await db.getRepository(StepEntity).save({ name: 'Final', agencyId: agency.id, stepKind: 'final', allowedNextStepIds: [] });
    await db.getRepository(StepEntity).save({ name: 'Fail', agencyId: agency.id, stepKind: 'fail', allowedNextStepIds: [] });
    const summary = await db.getRepository(StepEntity).save({
      name: 'Summary',
      agencyId: agency.id,
      agentId: agent.id,
      curationStage: 'summary',
      description: MEMORY_NOTIFICATION_STEP_DESCRIPTION,
      allowedNextStepIds: [final.id],
    });
    const operational = await db.getRepository(StepEntity).save({
      name: 'Consolidate',
      agencyId: agency.id,
      agentId: agent.id,
      curationStage: 'operational',
      description: MEMORY_EXTRACT_STEP_DESCRIPTION,
      allowedNextStepIds: [summary.id],
    });
    const classify = await db.getRepository(StepEntity).save({
      name: 'Classify',
      agencyId: agency.id,
      agentId: agent.id,
      curationStage: 'classify',
      description: MEMORY_REVIEW_STEP_DESCRIPTION,
      allowedNextStepIds: [operational.id],
    });
    await db.getRepository(AgencyEntity).update(agency.id, { entryStepId: classify.id });
    const engines = new MemoryEngineStoreService(db);
    const active = await engines.read({
      backend: MemoryBackendKind.OPERATIONAL,
      scope: { type: scope === 'user' ? MemoryStoreScopeType.USER : MemoryStoreScopeType.PROJECT, id: project.id },
      ...(scope === 'project' ? { project: { id: project.id } } : {}),
    });
    const document = structuredClone(active.revision.document);
    document.stages.find((stage) => stage.kind === 'extraction')!.options.agencyId = agency.id;
    const bridge = {
      specificationVersion: 'v3',
      provider: 'acp',
      modelId: 'auto',
      supportedUrls: {},
      doGenerate: async (options: any) => {
        const messages = options.prompt.map((message: any) => ({
          role: message.role,
          text:
            typeof message.content === 'string'
              ? message.content
              : message.content
                  .filter((part: any) => part.type === 'text')
                  .map((part: any) => part.text)
                  .join('\n'),
        }));
        const system = messages.find((message: any) => message.role === 'system')?.text ?? '';
        const stage = /Isolated stage: (\w+)/.exec(system)?.[1] ?? 'unknown';
        const inputPrompt = messages.map((message: any) => message.role + ': ' + message.text).join('\n\n');
        const text = await client.generate(inputPrompt, options.abortSignal);
        rawOutputs.push({ stage, text, inputPromptDigest: createHash('sha256').update(inputPrompt).digest('hex') });
        return {
          content: [{ type: 'text', text }],
          finishReason: { unified: 'stop', raw: 'end_turn' },
          usage: {
            inputTokens: { total: undefined, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
            outputTokens: { total: undefined, text: undefined, reasoning: undefined },
          },
          warnings: [],
        };
      },
      doStream: () => {
        throw new Error('No streaming in isolated evaluation');
      },
    };
    const evaluator = new MemoryEngineIsolatedEvaluatorService(
      db,
      { getModelInstanceAsync: async () => bridge } as never,
      { get: () => new HistoryCurationService(db, {} as never, {} as never, {} as never, {} as never) } as never,
    );
    const report = await evaluator.evaluate(document, scope as 'user' | 'project', project.id);
    results.push({
      scope,
      passed: report.passed,
      fixtureVersion: report.fixtureVersion,
      engineDocument: document,
      cases: report.cases,
      retrievalCases: report.retrievalCases,
      knownRows: report.knownRows,
      latencyMs: report.latencyMs,
      selections: client.selections,
      deniedRequests: client.deniedRequests,
      inputTokens: null,
      outputTokens: null,
      promptDigest: createHash('sha256')
        .update(JSON.stringify(document.stages.map(({ options, ...stage }) => stage)))
        .digest('hex'),
      rawOutputs,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    results.push({
      scope,
      passed: false,
      error: error instanceof Error ? error.name : 'UnknownError',
      errorCode: /^ACP_[A-Z_0-9]+$/.test(message) ? message : 'MODEL_OUTPUT_OR_DEADLINE_FAILURE',
      latencyMs: Date.now() - started,
      selections: client.selections,
      deniedRequests: client.deniedRequests,
      rawOutputs,
    });
  } finally {
    await client.close();
    await db.destroy();
  }
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, JSON.stringify({ provider: providerName, model: 'Auto', diagnosticOnly: true, activation: false, results }, null, 2) + '\n');
  const result = results.at(-1)!;
  console.log(JSON.stringify({ ...result, rawOutputs: undefined }));
  if (result.errorCode === 'ACP_PROVIDER_CAPACITY_ERROR') break;
}
if (results.length !== scopeNames.length || results.some((result) => result.passed !== true)) process.exitCode = 1;
