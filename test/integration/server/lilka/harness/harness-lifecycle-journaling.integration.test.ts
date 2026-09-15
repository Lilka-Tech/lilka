import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HarnessCheckpointService } from '@/server/lilka/harness/application/services/harness-checkpoint.service';
import { HarnessReconciliationService } from '@/server/lilka/harness/application/services/harness-reconciliation.service';
import { HarnessEventJournal } from '@/server/lilka/harness/domain/services/harness-event-journal.service';
import { HarnessFilesystemStore } from '@/server/lilka/harness/domain/services/harness-filesystem.store';
import { HarnessManifestParser } from '@/server/lilka/harness/domain/services/harness-manifest-parser.service';
import { HarnessMigrationService } from '@/server/lilka/harness/domain/services/harness-migration.service';
import { HarnessSecurityService } from '@/server/lilka/harness/domain/services/harness-security.service';
import { EMPTY_PROJECT_SNAPSHOT, type ProjectSnapshot, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

/**
 * End-to-end round-trip for the task-lifecycle journaling: the real
 * HarnessCheckpointService writes task/task-comment/trace/improvement/conversation
 * events into a real `.lilka`, then HarnessReconciliation reads them back into a
 * ProjectSnapshot. This proves a recipient who opens a shared `.lilka` receives
 * the complete lifecycle (chats, tasks, comments, handoffs, improvements).
 */
describe('Harness lifecycle journaling round-trip', () => {
  let root: string;
  let harnessRoot: string;
  let security: HarnessSecurityService;
  let filesystem: HarnessFilesystemStore;
  let journal: HarnessEventJournal;

  const PROJECT_ID = 'project';
  const TASK_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const TRACE_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const CONVERSATION_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const IMPROVEMENT_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const AGENT_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'lilka-lifecycle-'));
    harnessRoot = join(root, '.lilka');
    security = new HarnessSecurityService();
    const parser = new HarnessManifestParser(security);
    filesystem = new HarnessFilesystemStore(parser, security);
    journal = new HarnessEventJournal(filesystem, security);
    await new HarnessMigrationService(filesystem, journal).migrateV4(
      harnessRoot,
      ProjectSnapshotSchema.parse({ ...EMPTY_PROJECT_SNAPSHOT, meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, name: 'Lifecycle' } }),
    );
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  /** A HarnessCheckpointService whose `harness` collaborator writes to the real
   * journal, with sharing enabled. Refs are the canonical `type:id` identities. */
  function checkpointFixture() {
    const append = mock(async (_projectId: string, input: Record<string, unknown>) => {
      await journal.append(harnessRoot, { ...input, projectRef: PROJECT_ID } as never);
    });
    const status = mock(async () => ({ configured: true, state: 'dirty', sharingEnabled: true }));
    const getOrCreateHarnessRef = mock(async (_project: string, type: string, id: string) => `${type}:${id}`);
    const comments = { find: mock(async () => commentRows) } as never;
    const traceEvents = { find: mock(async () => traceEventRows) } as never;
    const traces = { findOne: mock(async () => traceRow) } as never;
    const service = new HarnessCheckpointService(
      { status, append } as never,
      { getOrCreateHarnessRef } as never,
      { warn: mock() } as never,
      comments,
      traceEvents,
      traces,
    );
    return service;
  }

  const commentRows = [
    {
      id: 'comment-1',
      taskId: TASK_ID,
      stepId: null,
      attempt: 1,
      authorType: 'agent',
      authorName: 'Reviewer',
      body: 'Durable finding recorded.',
      evidence: [{ kind: 'message', ref: 'message:m1' }],
      executionScope: null,
      createdAt: new Date('2026-09-06T00:00:30Z'),
    },
  ];
  const traceEventRows = [
    { sequence: 1, type: 'tool.call', status: 'ok', toolCallId: 'c1', occurredAt: new Date('2026-09-06T00:00:10Z'), payload: { toolName: 'read' } },
    {
      sequence: 2,
      type: 'tool.call',
      status: 'ok',
      toolCallId: 'handoff-1',
      occurredAt: new Date('2026-09-06T00:00:20Z'),
      payload: { toolName: 'send_task', target: 'Finalizado' },
    },
  ];
  const traceRow = { id: TRACE_ID, status: 'completed', createdAt: new Date('2026-09-06T00:00:00Z'), completedAt: new Date('2026-09-06T00:01:00Z') };

  function baseTask() {
    return {
      id: TASK_ID,
      projectId: PROJECT_ID,
      debugTraceId: TRACE_ID,
      agencyId: null,
      type: 'agency',
      status: 'completed',
      input: 'the input',
      output: 'the output',
      createdAt: new Date('2026-09-06T00:00:00Z'),
      updatedAt: new Date('2026-09-06T00:01:00Z'),
    } as never;
  }

  function baseImprovement() {
    return {
      id: IMPROVEMENT_ID,
      projectId: PROJECT_ID,
      targetType: 'agent_prompt',
      targetId: AGENT_ID,
      title: 'Tighten prompt',
      rationale: 'evidence',
      proposedChange: { systemPromptDelta: 'Check auth' },
      validationPlan: 'run suite',
      riskAssessment: 'low',
      status: 'applied',
      createdAt: new Date('2026-09-06T00:00:00Z'),
      updatedAt: new Date('2026-09-06T00:02:00Z'),
    } as never;
  }

  async function readback(): Promise<ProjectSnapshot> {
    const target = ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT);
    const reconciliation = new HarnessReconciliationService(filesystem, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
    await (reconciliation as never as { projectEvents(root: string, snapshot: ProjectSnapshot): Promise<void> }).projectEvents(harnessRoot, target);
    // Re-parse through the SAME strict schema the production import applies
    // (`apply-project-snapshot.use-case` → ProjectSnapshotSchema.parse). This is
    // what proves the journaled payloads are actually importable — a payload can
    // pass the permissive write schema and still be rejected here.
    return ProjectSnapshotSchema.parse(target);
  }

  it('journals the full task lifecycle and reconciles chats, tasks, comments, handoffs and improvements', async () => {
    const service = checkpointFixture();
    await service.taskCompleted(baseTask());
    await service.improvementCompleted(baseImprovement());
    await service.conversationCompleted({
      projectId: PROJECT_ID,
      conversationId: CONVERSATION_ID,
      title: 'Session',
      kind: 'agent',
      surface: 'chat',
      messages: [{ id: 'm1', role: 'user', content: 'hi', input: 'hi', output: null, streamParts: null, createdAt: new Date('2026-09-06T00:00:00Z') }],
    } as never);

    const snapshot = await readback();

    // Task + its comment + its trace are all present and cross-referenced.
    expect(snapshot.tasks.items.map((task) => task.ref)).toEqual([`task:${TASK_ID}`]);
    expect(snapshot.tasks.comments.map((comment) => comment.ref)).toEqual(['task-comment:comment-1']);
    expect(snapshot.tasks.comments[0]!.taskRef).toBe(`task:${TASK_ID}`);
    expect(snapshot.tasks.traces.map((trace) => trace.ref)).toEqual([`trace:${TRACE_ID}`]);

    // The handoff (send_task) is preserved in the trace content, in order.
    const content = snapshot.tasks.traces[0]!.content ?? [];
    expect(content).toHaveLength(2);
    expect((content[1]!.payload as Record<string, unknown>).toolName).toBe('send_task');

    // Conversation with its message and the improvement round-trip too.
    expect(snapshot.conversations.items.map((conversation) => conversation.ref)).toEqual([`conversation:${CONVERSATION_ID}`]);
    expect(snapshot.conversations.items[0]!.messages.map((message) => message.ref)).toEqual(['message:m1']);
    expect(snapshot.improvements.map((improvement) => improvement.ref)).toEqual([`improvement:${IMPROVEMENT_ID}`]);
    expect(snapshot.improvements[0]!.targetRef).toBe(`agent:${AGENT_ID}`);
  });

  it('is idempotent: re-emitting the same lifecycle does not duplicate reconciled entities', async () => {
    const service = checkpointFixture();
    for (let i = 0; i < 2; i += 1) {
      await service.taskCompleted(baseTask());
      await service.improvementCompleted(baseImprovement());
      await service.conversationCompleted({
        projectId: PROJECT_ID,
        conversationId: CONVERSATION_ID,
        title: 'Session',
        kind: 'agent',
        surface: 'chat',
        messages: [{ id: 'm1', role: 'user', content: 'hi', input: 'hi', output: null, streamParts: null, createdAt: new Date('2026-09-06T00:00:00Z') }],
      } as never);
    }
    const snapshot = await readback();
    expect(snapshot.tasks.items).toHaveLength(1);
    expect(snapshot.tasks.comments).toHaveLength(1);
    expect(snapshot.tasks.traces).toHaveLength(1);
    expect(snapshot.conversations.items).toHaveLength(1);
    expect(snapshot.improvements).toHaveLength(1);
  });

  it('normalizes non-positive attempts and imports a comment with a populated execution scope', async () => {
    // A comment whose attempt is 0 (defensive) and whose executionScope carries
    // an invocationPath with wrapperAttempt=0 must still parse under the strict
    // import schema, where attempt is positive-or-null and wrapperAttempt positive.
    const AGENCY_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
    const WRAPPER_STEP_ID = '11111111-1111-4111-8111-111111111111';
    const scopedComments = [
      {
        id: 'comment-scope',
        taskId: TASK_ID,
        stepId: null,
        attempt: 0,
        authorType: 'agent',
        authorName: 'Scoped',
        body: 'Nested-agency finding.',
        evidence: null,
        executionScope: {
          agencyId: AGENCY_ID,
          stepVisitId: 'visit-1',
          invocationPath: [
            {
              agencyId: AGENCY_ID,
              agencyName: 'Nested agency',
              wrapperStepId: WRAPPER_STEP_ID,
              wrapperStepName: 'Wrapper',
              wrapperVisitId: 'wrapper-visit-1',
              wrapperAttempt: 0,
            },
          ],
        },
        createdAt: new Date('2026-09-06T00:00:40Z'),
      },
    ];
    const append = mock(async (_projectId: string, input: Record<string, unknown>) => {
      await journal.append(harnessRoot, { ...input, projectRef: PROJECT_ID } as never);
    });
    const service = new HarnessCheckpointService(
      { status: mock(async () => ({ configured: true, state: 'dirty', sharingEnabled: true })), append } as never,
      { getOrCreateHarnessRef: mock(async (_p: string, type: string, id: string) => `${type}:${id}`) } as never,
      { warn: mock() } as never,
      { find: mock(async () => scopedComments) } as never,
      { find: mock(async () => []) } as never,
      { findOne: mock(async () => null) } as never,
    );
    await service.taskCompleted({ ...(baseTask() as object), debugTraceId: null } as never);

    // readback() re-parses via the strict ProjectSnapshotSchema; a leaked 0 for
    // attempt or wrapperAttempt would throw here.
    const snapshot = await readback();
    const comment = snapshot.tasks.comments.find((item) => item.ref === 'task-comment:comment-scope');
    expect(comment).toBeDefined();
    expect(comment?.attempt ?? null).toBeNull();
    const invocation = comment?.executionScope?.invocationPath[0];
    expect(invocation?.wrapperAttempt).toBe(1);
    expect(invocation?.agencyRef).toBe(`agency:${AGENCY_ID}`);
  });

  it('writes nothing to the journal when sharing is disabled', async () => {
    const append = mock(async (_projectId: string, input: Record<string, unknown>) => {
      await journal.append(harnessRoot, { ...input, projectRef: PROJECT_ID } as never);
    });
    const service = new HarnessCheckpointService(
      { status: mock(async () => ({ configured: true, state: 'dirty', sharingEnabled: false })), append } as never,
      { getOrCreateHarnessRef: mock(async (_p: string, type: string, id: string) => `${type}:${id}`) } as never,
      { warn: mock() } as never,
      { find: mock(async () => commentRows) } as never,
      { find: mock(async () => traceEventRows) } as never,
      { findOne: mock(async () => traceRow) } as never,
    );
    await service.taskCompleted(baseTask());
    await service.improvementCompleted(baseImprovement());
    expect(append.mock.calls).toHaveLength(0);
    const snapshot = await readback();
    expect(snapshot.tasks.items).toHaveLength(0);
    expect(snapshot.improvements).toHaveLength(0);
  });
});
