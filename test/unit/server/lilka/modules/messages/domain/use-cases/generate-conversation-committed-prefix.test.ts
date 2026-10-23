import { AssistantStreamCollectorService } from '@/server/lilka/messages/domain/services/assistant-stream-collector.service';
import { DiagnosticStorageQuotaError } from '@/server/lilka/execution-traces/application/services/diagnostic-storage-budget';
import { StreamCapacityError } from '@/server/lilka/messages/domain/services/stream-resource-budget';
import { describe, expect, it } from 'bun:test';
import { ConversationContextHookService } from '@/server/lilka/messages/domain/services/conversation-context-hook.service';
import { FallbackContinuationService } from '@/server/lilka/messages/domain/services/fallback-continuation.service';
import { StreamIdlePauseTracker } from '@/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';
import { StreamIdleTimeoutError } from '@/server/lilka/messages/domain/services/stream-idle-timeout';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { GenerationUnsupportedError } from '@/server/shared/modules/ai/generation-execution-policy';

import { DataSource } from 'typeorm';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ExecutionJournalService } from '@/server/lilka/execution-traces/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/application/services/execution-trace.service';
import { migrateDiagnosticStorageBudget } from '@/server/lilka/execution-traces/application/services/diagnostic-storage-budget';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { ExecutionModelCallEntity } from '@/server/lilka/execution-traces/domain/entities/execution-model-call.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/execution-traces/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/execution-traces/domain/entities/trace-event.entity';
import { TraceRedactionService } from '@/server/lilka/execution-traces/domain/services/trace-redaction.service';
function createLogger(onStorageFull?: () => void) {
  return {
    setContext: () => {},
    info: () => {},
    warn: () => {},
    error: (entry: unknown) => { if(entry && typeof entry==='object' && 'code' in entry && entry.code==='SQLITE_FULL') onStorageFull?.(); },
    debug: () => {},
    trace: () => {},
  } as any;
}

function createModuleRef() {
  return { get: () => null, resolve: async () => null } as any;
}

function createAcpWarmSession() {
  return {
    ensure: async () => null,
    release: async () => {},
    heartbeat: async () => {},
    acquire: () => {
      throw new Error('unavailable');
    },
    releaseAcquire: () => {},
    invalidate: () => {},
  } as any;
}

function createAcpUserPromptCoordinator() {
  return { hasPending: () => false, cancelPending: () => undefined } as any;
}

function createStreamIdlePauseTracker() {
  return new StreamIdlePauseTracker();
}

function createFallbackContinuation() {
  return new FallbackContinuationService();
}

for (const mode of ['quota', 'zero', 'post-save', 'physical-full', 'physical-cancel'] as const)
  it(`actual UseCase+fileSQLite ${mode} preserves only committed prefix and one canonical identity`, async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'lilka-canonical-prefix-'));
    const db = await new DataSource({
      type: 'sqlite',
      database: path.join(directory, 'data.db'),
      entities: [ExecutionTraceEntity, ExecutionModelCallEntity, ResponsePartBatchEntity, TraceEventEntity],
      synchronize: true,
    }).initialize();
    await db.query('CREATE TABLE canonical_message(id TEXT PRIMARY KEY,generationRunId TEXT,text TEXT,parts TEXT,status TEXT)');
    await migrateDiagnosticStorageBudget(db, {
      bytes: 1024 * 1024,
      rows: 1000,
    });
    const absent = {
      findOne: async () => null,
      find: async () => [],
      findBy: async () => [],
      update: async () => undefined,
    };
    const redaction = new TraceRedactionService();
    const traces = new ExecutionTraceService(
      createLogger(),
      db.getRepository(ExecutionTraceEntity),
      db.getRepository(TraceEventEntity),
      absent as any,
      absent as any,
      absent as any,
      absent as any,
      redaction,
      undefined,
      db,
    );
    const journal = new ExecutionJournalService(
      db.getRepository(ExecutionModelCallEntity),
      db.getRepository(ResponsePartBatchEntity),
      traces,
      redaction,
      db,
    );
    const conversationId = crypto.randomUUID(),
      agentId = crypto.randomUUID(),
      projectId = crypto.randomUUID(),
      runId = crypto.randomUUID();
    const model = {
      id: crypto.randomUUID(),
      name: 'fixture',
      contextWindow: 8192,
      provider: { name: 'fixture' },
    };
    const activeHistory: any[] = [],
      recomposedHistory: any[] = [];
    const scenario: string = 'harness';
    const cancellation = new AbortController();
    let fullObservations = 0;
    let releaseStorage: ReturnType<typeof setTimeout> | undefined;
    const physical = mode === 'physical-full' || mode === 'physical-cancel';
    let prepareCalls = 0,
      capturedModelInput: any,
      capturedAcpInput: any,
      persistedUserMetadata: any,
      persistedGeneration: any,
      requests = 0;
    try {
      const useCase = new GenerateConversationStreamUseCase(
        { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
        {
          generateStream: async function* (input: any) {
            capturedModelInput = input;
            requests++;
            if (mode !== 'zero') {
              yield { type: 'text-delta', text: 'CONFIRMED_PREFIX' };
              await new Promise((r) => setTimeout(r, 130));
            }
            if (physical) { const [{page_count:pages}]=await db.query('PRAGMA page_count'); await db.query(`PRAGMA max_page_count=${Number(pages)}`); }
            else if (mode !== 'post-save') await db.query('UPDATE diagnostic_storage_budget SET maxBytes=usedBytes,maxRows=usedRows WHERE id=1');
            yield { type: 'text-delta', text: physical ? 'UNCOMMITTED_TAIL'.repeat(2000) : 'UNCOMMITTED_TAIL' };
            if (mode !== 'post-save') {
              await new Promise((r) => setTimeout(r, 130));
              yield { type: 'text-delta', text: 'TRIGGER_FAILURE' };
            }
            return {
              text: 'CONFIRMED_PREFIXUNCOMMITTED_TAIL',
              streamParts: [],
            };
          },
        } as any,
        {
          generateStream: async function* (input: any) {
            capturedAcpInput = input;
            if (input.abortSignal?.aborted) yield { type: 'text-delta', text: '' } as any;
            yield {
              type: 'reasoning-delta',
              text: 'partial primary reasoning',
            } as any;
            if (scenario === 'quota-full') throw new DiagnosticStorageQuotaError();
            if (scenario === 'stream-capacity') throw new StreamCapacityError('fixture capacity exceeded');
            throw new Error('ACP process exited with code 1');
          },
        } as any,
        {
          getOrCreateDefault: async () => ({
            defaultMaxTokens: 1000,
            defaultTimeout: 30000,
          }),
        } as any,
        {
          findHistoryByConversationId: async () => activeHistory,
          findContextHistoryByConversationId: async () => activeHistory,
          createUserConversationMessage: async () => ({ id: 'message-1' }),
          updateMessage: async (id: string, update: any) => {
            if (update.lifecycleStatus) {
              expect(capturedModelInput.abortSignal.aborted).toBe(true);
            }
            if (update.lifecycleStatus) await db.query('UPDATE canonical_message SET status=? WHERE id=?', [update.lifecycleStatus, id]);
            return { id, ...update };
          },
          createAssistantConversationMessage: async (_conversationId: string, generation: any, _user: any, runId: any) => {
            const id = crypto.randomUUID();
            await db.query('INSERT INTO canonical_message(id,generationRunId,text,parts,status) VALUES(?,?,?,?,?)', [
              id,
              runId,
              generation.text,
              JSON.stringify(generation.streamParts),
              'completed',
            ]);
            if (mode === 'post-save') await db.query('UPDATE diagnostic_storage_budget SET maxBytes=usedBytes,maxRows=usedRows WHERE id=1');
            return { id, role: 'assistant' };
          },
        } as any,
        {
          queryAgentById: async () => ({
            id: agentId,
            name: 'ACP then model',
            type: AgentType.ACP,
            contextStrategy: 'compact',
            systemPrompt: 'system',
            model,
            resolvedExecutionSequence: [{ type: 'model', entity: model }],
          }),
        } as any,
        {
          queryById: async () => ({ id: conversationId, projectId }),
          touch: async () => ({
            id: conversationId,
            kind: ConversationKind.AGENT,
            surface: ConversationSurface.CHAT,
            projectId,
            updatedAt: new Date(),
          }),
        } as any,
        {
          resolve: async (prompt: string) => ({
            originalPrompt: prompt,
            prompt: scenario === 'harness' ? 'TARGET=api' : prompt,
            parts: [],
            explicitSkills: [],
            fileMentions: [],
            appliedCommandProvenance: {
              commandId: 'command-1',
              projectId: 'project-1',
              name: 'deploy',
              templateHash: 'hash-1',
            },
          }),
        } as any,
        { resolve: async () => [] } as any,
        new AssistantStreamCollectorService(),
        {
          execute: async (input: any) => {
            prepareCalls += 1;

            expect(input.contextOverhead[0]).toBe('system');

            if (input.backend === 'model') {
              expect(input.model).toBe(model);
              return {
                history: recomposedHistory,
                conversationContext: 'checkpoint',
                excluded: activeHistory,
              };
            }
            return { history: activeHistory, excluded: [] };
          },
        } as any,
        {
          buildContext: async () => ({
            userMemory: {
              scopeType: 'user',
              scopeId: 'user-1',
              entries: [
                {
                  id: 'memory-1',
                  title: 'Remembered',
                  content: 'remembered context',
                },
              ],
            },
          }),
        } as any,
        createModuleRef(),
        { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
        createAcpWarmSession(),
        createAcpUserPromptCoordinator(),
        createStreamIdlePauseTracker(),
        createFallbackContinuation(),
        createLogger(() => {
          fullObservations++;
          if (mode === 'physical-cancel') cancellation.abort(new Error('Actual input cancellation during FULL recovery'));
          releaseStorage = setTimeout(() => { void db.query('PRAGMA max_page_count=2147483646'); }, 20);
        }),
      );

      (useCase as any).executionTraces = traces;
      (useCase as any).executionJournal = journal;
      (useCase as any).worktrees = {
        listProjectWorktrees: async () => ({
          repositories: [],
          workspacePath: directory,
        }),
      };
      await expect(
        (async () => {
          for await (const _ of useCase.execute({
            conversationId: conversationId as any,
            agentId: agentId as any,
            generationRunId: runId as any,
            userPrompt: 'fixture',
            abortSignal: cancellation.signal,
          })) {
          }
        })(),
      ).rejects.toThrow(physical ? 'SQLITE_FULL' : 'DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED');
      if (physical) { expect(fullObservations).toBe(1); expect(cancellation.signal.aborted).toBe(mode === 'physical-cancel'); const expectedStatus=mode==='physical-cancel'?'cancelled':'failed'; expect((await db.query('SELECT status FROM execution_model_call_entity')).map((row: {status:string})=>row.status)).toEqual([expectedStatus]); expect((await db.query('SELECT status FROM execution_trace_entity')).map((row: {status:string})=>row.status)).toEqual([expectedStatus]); }
      const rows = await db.query('SELECT * FROM canonical_message');
      expect(rows).toHaveLength(1);
      expect(rows[0].generationRunId).toBe(runId);
      expect(requests).toBe(1);
      expect(capturedAcpInput).toBeUndefined();
      const batches = await db.query('SELECT body FROM response_part_batch_entity ORDER BY rowid');
      const committed = batches
        .flatMap((b: any) => JSON.parse(b.body))
        .filter((p: any) => p.type === 'text-delta')
        .map((p: any) => p.payload.text)
        .join('');
      expect(rows[0].text).toBe(committed);
      expect((await db.query('SELECT COUNT(*) AS n FROM execution_model_call_entity'))[0].n).toBe(1);
      if (mode === 'post-save') {
        expect(rows[0].status).toBe('completed');
        expect(committed).toBe('CONFIRMED_PREFIXUNCOMMITTED_TAIL');
      } else {
        expect(rows[0].status).toBe(mode === 'physical-cancel' ? 'cancelled' : 'failed');
        expect(committed).toBe(mode === 'zero' ? '' : 'CONFIRMED_PREFIX');
        expect(rows[0].text).not.toContain('UNCOMMITTED');
      }
    } finally {
      if (releaseStorage) clearTimeout(releaseStorage);
      await db.destroy();
      await rm(directory, { recursive: true, force: true });
    }
  });
