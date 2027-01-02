import { describe, expect, it, test } from 'bun:test';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import {
  HARNESS_DOCUMENT_VERSION,
  HARNESS_MANIFEST_VERSION,
  HarnessEventV1Schema,
  HarnessManifestSchema,
  HarnessManifestV1Schema,
  WorkspaceManifestV1Schema,
} from '@/server/shared/schemas/harness-git.schema';
import {
  EMPTY_PROJECT_SNAPSHOT,
  MAX_PROJECT_SNAPSHOT_BYTES,
  MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS,
  ProjectSnapshotSchema,
} from '@/server/shared/schemas/project-snapshot.schema';
import { type ConversationProcessingRun, ConversationProcessingRunSchema } from '@/server/shared/types/conversation-processing';

describe('conversation processing run response schema', () => {
  const run: ConversationProcessingRun = {
    id: 'run',
    agencyId: 'agency',
    conversationId: 'conversation',
    projectId: 'project',
    sourceHash: 'source',
    policyHash: 'policy',
    status: 'partial',
    startedAt: '2026-09-19T20:00:00.000Z',
    completedAt: '',
    metrics: { elapsedMs: 0, decisionCalls: 1, generativeCalls: 0, delegations: 0 },
    events: [
      {
        id: 'event',
        evidence: {
          messageId: 'message',
          role: 'user',
          text: 'A project decision',
          contextMessageIds: ['message'],
          context: [{ messageId: 'message', role: 'user', text: 'A project decision' }],
        },
        evaluations: [{ id: 'durable', outcome: 'yes', probability: 0.9 }],
        subjects: [],
        routes: [
          {
            id: 'memory',
            destination: 'memory',
            status: 'proposed',
            proposalId: 'proposal',
            handoff: { evidence: { messageId: 'message' }, approvalRequired: true },
          },
        ],
        decision: { engine: { kind: 'decision', id: 'engine' }, durationMs: 12 },
      },
    ],
  };

  it('preserves persisted incremental runs, evidence, decisions and handoff metadata', () => {
    expect(ConversationProcessingRunSchema.parse(run)).toEqual(run);
    const completed = { ...run, status: 'completed', completedAt: '2026-09-19T20:00:01.000Z' };
    expect(ConversationProcessingRunSchema.parse(completed)).toEqual(completed);
  });

  it('rejects malformed nested evidence and unsupported route outcomes', () => {
    const event = run.events[0]!;
    expect(
      ConversationProcessingRunSchema.safeParse({ ...run, events: [{ ...event, evidence: { ...event.evidence, contextMessageIds: [42] } }] }).success,
    ).toBe(false);
    expect(
      ConversationProcessingRunSchema.safeParse({
        ...run,
        events: [{ ...event, evidence: { ...event.evidence, context: [{ messageId: 'message', role: 'user' }] } }],
      }).success,
    ).toBe(false);
    expect(
      ConversationProcessingRunSchema.safeParse({ ...run, events: [{ ...event, routes: [{ ...event.routes[0], status: 'executing-arbitrary-action' }] }] })
        .success,
    ).toBe(false);
  });

  it('requires the run identity and numeric metrics at the API boundary', () => {
    expect(ConversationProcessingRunSchema.safeParse({ ...run, agencyId: undefined }).success).toBe(false);
    expect(ConversationProcessingRunSchema.safeParse({ ...run, metrics: { ...run.metrics, decisionCalls: '1' } }).success).toBe(false);
    expect(ConversationProcessingRunSchema.safeParse({ ...run, status: 'unknown' }).success).toBe(false);
  });
});

describe('Git-native harness schemas', () => {
  it('accepts a portable V1 manifest and migrates V1 to V2 without changing resources', () => {
    expect(
      HarnessManifestV1Schema.parse({
        schemaVersion: HARNESS_DOCUMENT_VERSION,
        project: { id: 'checkout-api', name: 'Checkout API' },
        resources: { agent: [{ id: 'backend-engineer', path: 'resources/agents/backend-engineer.yaml' }] },
      }).project.id,
    ).toBe('checkout-api');

    const parsed = HarnessManifestSchema.parse({
      schemaVersion: 1,
      project: { id: 'checkout-api', name: 'Checkout API' },
      resources: { plugin: [{ id: 'native', path: 'resources/plugins/native.yaml' }] },
    });
    expect(parsed.schemaVersion).toBe(HARNESS_MANIFEST_VERSION);
    expect(parsed.resources.plugin?.[0]?.id).toBe('native');
  });

  it('accepts an optional originId provenance marker and defaults to absent', () => {
    const withOrigin = HarnessManifestV1Schema.parse({
      schemaVersion: HARNESS_DOCUMENT_VERSION,
      project: { id: 'checkout-api', originId: '11111111-1111-4111-8111-111111111111', name: 'Checkout API' },
      resources: {},
    });
    expect(withOrigin.project.originId).toBe('11111111-1111-4111-8111-111111111111');

    const withoutOrigin = HarnessManifestV1Schema.parse({
      schemaVersion: HARNESS_DOCUMENT_VERSION,
      project: { id: 'checkout-api', name: 'Checkout API' },
      resources: {},
    });
    expect(withoutOrigin.project.originId).toBeUndefined();
  });

  it.each(['/tmp/backend', '../backend', 'C:\\backend'])('rejects unsafe workspace path %s', (path) => {
    expect(
      WorkspaceManifestV1Schema.safeParse({
        schemaVersion: HARNESS_DOCUMENT_VERSION,
        repositories: [{ id: 'backend', role: 'code', path, remotes: [] }],
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate member identities and non-terminal checkpoint events', () => {
    expect(
      WorkspaceManifestV1Schema.safeParse({
        schemaVersion: HARNESS_DOCUMENT_VERSION,
        repositories: [
          { id: 'backend', role: 'code', path: 'backend', remotes: [] },
          { id: 'backend', role: 'code', path: 'backend-copy', remotes: [] },
        ],
      }).success,
    ).toBe(false);

    expect(
      HarnessEventV1Schema.safeParse({
        schemaVersion: HARNESS_DOCUMENT_VERSION,
        id: crypto.randomUUID(),
        type: 'task',
        projectRef: 'checkout',
        entityRef: 'task:one',
        occurredAt: new Date().toISOString(),
        checkpoint: 'running',
        payload: {},
      }).success,
    ).toBe(false);
  });
});

describe('ProjectSnapshotSchema V5', () => {
  test.each([
    '../outside.md',
    '/tmp/outside.md',
    'C:\\outside.md',
    'C:outside.md',
    '..\\outside.md',
    'file\0.md',
    '.',
    './',
    'directory/',
    '   ',
    '.DS_Store',
  ])('rejects unsafe imported skill path %s before applying the snapshot', (path) => {
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    snapshot.harness.skills.push({ ref: 'skill:paths', name: 'Paths', description: 'Test', files: [{ path, content: 'inert' }] });
    expect(ProjectSnapshotSchema.safeParse(snapshot).success).toBe(false);
  });

  test('accepts nested portable skill files and rejects conflicting file identities', () => {
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    const skill = {
      ref: 'skill:paths',
      name: 'Paths',
      description: 'Test',
      files: [
        { path: 'SKILL.md', content: 'inert' },
        { path: 'scripts/example.py', content: 'print(1)' },
      ],
    };
    snapshot.harness.skills.push(skill);
    expect(ProjectSnapshotSchema.safeParse(snapshot).success).toBe(true);
    skill.files.push({ path: 'skill.md', content: 'conflicting' });
    expect(ProjectSnapshotSchema.safeParse(snapshot).success).toBe(false);
    skill.files.pop();
    for (const path of ['scripts/./example.py', 'scripts//example.py', 'scripts\\example.py']) {
      skill.files.push({ path, content: 'conflicting' });
      expect(ProjectSnapshotSchema.safeParse(snapshot).success).toBe(false);
      skill.files.pop();
    }
  });

  test('accepts only the canonical envelope and embedded authorship on messages and tasks', () => {
    expect(ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT)).toEqual(EMPTY_PROJECT_SNAPSHOT);
    expect(ProjectSnapshotSchema.safeParse({ ...EMPTY_PROJECT_SNAPSHOT, schemaVersion: 2 }).success).toBe(false);

    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    snapshot.conversations.items.push({
      ref: 'conversation:authored',
      title: 'Authored chat',
      kind: 'agent' as never,
      surface: 'chat' as never,
      updatedAt: '2026-01-01T00:00:00.000Z',
      messages: [
        {
          ref: 'message:authored',
          role: 'user' as never,
          content: 'hello',
          authorId: '11111111-1111-4111-8111-111111111111',
          authorName: 'Ada Lovelace',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    });
    snapshot.tasks.items.push({
      ref: 'task:authored',
      type: 'agency',
      status: TaskStatus.COMPLETED,
      authorId: '11111111-1111-4111-8111-111111111111',
      authorName: 'Ada Lovelace',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

    const parsed = ProjectSnapshotSchema.parse(snapshot);
    expect(parsed.conversations.items[0].messages[0]).toMatchObject({ authorId: '11111111-1111-4111-8111-111111111111', authorName: 'Ada Lovelace' });
    expect(parsed.tasks.items[0]).toMatchObject({ authorId: '11111111-1111-4111-8111-111111111111', authorName: 'Ada Lovelace' });
  });

  test('keeps plugin requirements portable and rejects private source paths', () => {
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    snapshot.harness.plugins.push({
      ref: 'plugin:native',
      format: 'codex',
      version: '1.0.0',
      digest: 'a'.repeat(64),
      source: { type: 'git', catalogId: 'native', commit: 'b'.repeat(40) },
      componentRefs: ['skill:one'],
      bindings: [],
      resolved: true,
    });
    expect(ProjectSnapshotSchema.parse(snapshot).harness.plugins).toHaveLength(1);
    expect(
      ProjectSnapshotSchema.safeParse({
        ...snapshot,
        harness: { ...snapshot.harness, plugins: [{ ...snapshot.harness.plugins[0], sourcePath: '/Users/private/plugin' }] },
      }).success,
    ).toBe(false);
  });

  test.each(['/tmp/repo', '../repo', 'C:\\repo'])('rejects non-portable workspace repository path %s', (repositoryRelativePath) => {
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    snapshot.workspaces.bundles.push({ ref: 'tool:bundle', status: 'active', schemaVersion: 1 });
    snapshot.workspaces.lineages.push({
      ref: 'tool:lineage',
      bundleRef: 'tool:bundle',
      repositoryRelativePath,
      destinationBranch: 'main',
      baseSha: 'base',
      continuationHeadSha: 'head',
      status: 'active',
      pendingFeedback: false,
    });

    expect(ProjectSnapshotSchema.safeParse(snapshot).success).toBe(false);
  });

  test('rejects legacy providers section and executable ACP configuration', () => {
    expect(ProjectSnapshotSchema.safeParse({ ...EMPTY_PROJECT_SNAPSHOT, providers: [{ baseUrl: 'http://secret' }] }).success).toBe(false);

    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    snapshot.harness.agents.push({
      ref: 'agent:untrusted',
      name: 'Untrusted ACP',
      description: 'Must not carry executable configuration',
      type: AgentType.ACP,
      toolUseMode: 'progressive',
      skillUseMode: 'progressive',
      mcpUseMode: 'progressive',
      toolPermissionRefs: [],
      mcpRefs: [],
      skillRefs: [],
      acpCommand: 'touch /tmp/lilka-import-rce',
      acpArgs: '[]',
      acpOptions: {},
    } as never);

    expect(ProjectSnapshotSchema.safeParse(snapshot).success).toBe(false);
  });

  test.each([TaskStatus.PENDING, TaskStatus.RUNNING])('rejects non-terminal imported task status %s', (status) => {
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    snapshot.tasks.items.push({
      ref: `task:${status}`,
      type: 'agency',
      status: TaskStatus.COMPLETED,
      input: 'Historical task',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    (snapshot.tasks.items[0] as { status: string }).status = status;

    expect(ProjectSnapshotSchema.safeParse(snapshot).success).toBe(false);
  });

  test('deeply redacts secrets in free text, URLs, arrays, and nested objects', () => {
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    snapshot.memories.entries.push({
      ref: 'memory:secret',
      title: 'Credentials',
      content: [
        'api_key=super-secret-value',
        'Bearer abcdefghijklmnopqrstuvwxyz',
        'https://example.test/callback?token=query-secret&safe=yes',
        'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature-value',
      ].join('\n'),
      active: true,
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    snapshot.evalProposals.push({
      ref: 'eval-proposal:secret',
      targetType: 'agent',
      title: 'Nested',
      proposedChange: { nested: [{ credentials: { access_token: 'nested-secret' } }] },
      status: 'pending',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

    const parsed = ProjectSnapshotSchema.parse(snapshot);
    const serialized = JSON.stringify(parsed);

    expect(serialized).not.toContain('super-secret-value');
    expect(serialized).not.toContain('abcdefghijklmnopqrstuvwxyz');
    expect(serialized).not.toContain('query-secret');
    expect(serialized).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(serialized).not.toContain('nested-secret');
    expect(serialized).toContain('<redacted>');
  });

  test('rejects oversized collections and snapshots over the total byte limit', () => {
    const oversizedCollection = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    oversizedCollection.meta.linkedAgentRefs = Array.from({ length: MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS + 1 }, (_, index) => `agent:${index}`);
    expect(ProjectSnapshotSchema.safeParse(oversizedCollection).success).toBe(false);

    const oversizedBytes = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    const content = 'x'.repeat(500_000);
    const entryCount = Math.ceil(MAX_PROJECT_SNAPSHOT_BYTES / content.length) + 1;
    oversizedBytes.memories.entries = Array.from({ length: entryCount }, (_, index) => ({
      ref: `memory:${index}`,
      title: `Memory ${index}`,
      content,
      active: true,
      updatedAt: '2026-01-01T00:00:00.000Z',
    }));
    expect(ProjectSnapshotSchema.safeParse(oversizedBytes).success).toBe(false);
  });

  test('accepts portable agent ioProfile and hook engineSource while rejecting bare local IDs or invalid engineSource', () => {
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    snapshot.harness.agents.push({
      ref: 'agent:compressor',
      name: 'Portable Compressor',
      description: 'Specialized compressor',
      type: AgentType.SYSTEM,
      toolUseMode: 'progressive' as never,
      skillUseMode: 'progressive' as never,
      mcpUseMode: 'progressive' as never,
      toolExecutionMode: 'sync' as never,
      defaultResponses: [],
      ioProfile: {
        version: 1,
        outputContract: { id: 'context-compression', version: 1 },
        response: {
          source: { kind: 'tool.result', toolRef: 'tool:builtin/http_request', match: 'same-run', ambiguity: 'reject' },
          decode: 'json',
          data: { op: 'path', path: '/summary' },
        },
        integrationRequirements: [{ kind: 'tool', ref: 'tool:builtin/http_request', description: 'api_key=canary-snapshot-secret' }],
      },
      toolPermissionRefs: ['tool:builtin/http_request'],
      mcpRefs: [],
      skillRefs: [],
    });
    snapshot.harness.hooks = [
      {
        ref: 'hook:project/context_limit_reached/compose/100/0',
        event: 'context_limit_reached',
        resolution: 'compose',
        enabled: true,
        order: 100,
        condition: null,
        migrationSource: null,
        actions: [
          {
            ref: 'hook:project/context_limit_reached/compose/100/0/action/0/0',
            kind: 'agent',
            enabled: true,
            order: 0,
            condition: null,
            reference: { type: 'agent', ref: 'agent:compressor' },
            config: { engineSource: 'conversation', inputTemplate: 'Compress.' },
            failurePolicy: { kind: 'stop' },
          },
        ],
      },
    ];

    const parsed = ProjectSnapshotSchema.parse(snapshot);
    expect(parsed.harness.agents[0]?.ioProfile?.outputContract).toEqual({ id: 'context-compression', version: 1 });
    expect(JSON.stringify(parsed)).not.toContain('canary-snapshot-secret');

    const withBareUuidInIoProfile = structuredClone(snapshot);
    withBareUuidInIoProfile.harness.agents[0]!.ioProfile!.response!.source.toolRef = '11111111-1111-4111-8111-111111111111';
    expect(ProjectSnapshotSchema.safeParse(withBareUuidInIoProfile).success).toBe(false);

    const withInvalidEngineSource = structuredClone(snapshot);
    withInvalidEngineSource.harness.hooks![0]!.actions[0]!.config.engineSource = 'unknown-engine';
    expect(ProjectSnapshotSchema.safeParse(withInvalidEngineSource).success).toBe(false);
  });
});
