import { describe, expect, test } from 'bun:test';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import {
  EMPTY_PROJECT_SNAPSHOT,
  MAX_PROJECT_SNAPSHOT_BYTES,
  MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS,
  PROJECT_SNAPSHOT_VERSION,
  ProjectSnapshotSchema,
} from '@/server/shared/schemas/project-snapshot.schema';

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

  test('accepts only the canonical V4 envelope', () => {
    expect(ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT)).toEqual(EMPTY_PROJECT_SNAPSHOT);
    expect(ProjectSnapshotSchema.safeParse({ ...EMPTY_PROJECT_SNAPSHOT, schemaVersion: 2 }).success).toBe(false);
  });

  test('migrates a V9 package (without embedded authorship) to the current version', () => {
    const legacy = structuredClone(EMPTY_PROJECT_SNAPSHOT) as unknown as Record<string, any>;
    legacy.schemaVersion = 9;
    legacy.conversations.items = [
      {
        ref: 'conversation:legacy',
        title: 'Legacy chat',
        kind: 'agent',
        surface: 'chat',
        updatedAt: '2026-01-01T00:00:00.000Z',
        messages: [{ ref: 'message:legacy', role: 'user', content: 'hi', createdAt: '2026-01-01T00:00:00.000Z' }],
      },
    ];
    const migrated = ProjectSnapshotSchema.parse(legacy);
    expect(migrated.schemaVersion).toBe(PROJECT_SNAPSHOT_VERSION);
    // Authorship is additive: absent in v9, parses fine with authorId/authorName undefined.
    expect(migrated.conversations.items[0].messages[0].authorId).toBeUndefined();
    expect(migrated.conversations.items[0].messages[0].authorName).toBeUndefined();
  });

  test('accepts embedded authorship on messages and tasks', () => {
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

  test('defaults the workspace section for snapshots produced before multi-repo export', () => {
    const legacy = structuredClone(EMPTY_PROJECT_SNAPSHOT) as Record<string, unknown>;
    delete legacy.workspaces;

    expect(ProjectSnapshotSchema.parse(legacy).workspaces).toEqual({ bundles: [], lineages: [], revisionSets: [], promotions: [] });
  });

  test('migrates V6 to the current version and adds empty portable capability sets', () => {
    const legacy = structuredClone(EMPTY_PROJECT_SNAPSHOT) as unknown as Record<string, unknown>;
    legacy.schemaVersion = 6;
    const harness = legacy.harness as Record<string, unknown>;
    delete harness.plugins;
    const migrated = ProjectSnapshotSchema.parse(legacy);
    expect(migrated.schemaVersion).toBe(PROJECT_SNAPSHOT_VERSION);
    expect(migrated.harness.plugins).toEqual([]);
    expect(migrated.harness.tools).toEqual([]);
    expect(migrated.harness.toolPacks).toEqual([]);
  });

  test('upgrades V7 comments as flat legacy comments without inferring execution scope', () => {
    const legacy = structuredClone(EMPTY_PROJECT_SNAPSHOT) as unknown as Record<string, any>;
    legacy.schemaVersion = 7;
    legacy.tasks.comments = [
      {
        ref: 'comment:legacy',
        taskRef: 'task:legacy',
        type: 'note',
        authorType: 'agent',
        authorName: 'Legacy agent',
        body: 'Legacy comment',
        evidence: [],
        createdAt: new Date(0).toISOString(),
      },
    ];

    const migrated = ProjectSnapshotSchema.parse(legacy);
    expect(migrated.schemaVersion).toBe(PROJECT_SNAPSHOT_VERSION);
    expect(migrated.tasks.comments[0]).toMatchObject({ stepRef: null, attempt: null, executionScope: null });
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

  test('rejects provider and credential-shaped legacy sections', () => {
    expect(ProjectSnapshotSchema.safeParse({ ...EMPTY_PROJECT_SNAPSHOT, providers: [{ baseUrl: 'http://secret' }] }).success).toBe(false);
  });

  test('rejects executable ACP configuration', () => {
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    snapshot.harness.agents.push({
      ref: 'agent:untrusted',
      name: 'Untrusted ACP',
      description: 'Must not carry executable configuration',
      type: AgentType.ACP,
      toolUseMode: 'direct',
      skillUseMode: 'direct',
      mcpUseMode: 'direct',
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
    snapshot.improvements.push({
      ref: 'improvement:secret',
      targetType: 'agent',
      title: 'Nested',
      proposedChange: {
        nested: [{ credentials: { access_token: 'nested-secret' } }],
      },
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

  test('rejects oversized collections', () => {
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    snapshot.meta.linkedAgentRefs = Array.from({ length: MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS + 1 }, (_, index) => `agent:${index}`);

    expect(ProjectSnapshotSchema.safeParse(snapshot).success).toBe(false);
  });

  test('rejects snapshots over the total byte limit', () => {
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    const content = 'x'.repeat(500_000);
    const entryCount = Math.ceil(MAX_PROJECT_SNAPSHOT_BYTES / content.length) + 1;
    snapshot.memories.entries = Array.from({ length: entryCount }, (_, index) => ({
      ref: `memory:${index}`,
      title: `Memory ${index}`,
      content,
      active: true,
      updatedAt: '2026-01-01T00:00:00.000Z',
    }));

    expect(ProjectSnapshotSchema.safeParse(snapshot).success).toBe(false);
  });

  test('accepts portable agent ioProfile and hook engineSource while rejecting bare local IDs or invalid engineSource', () => {
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    snapshot.harness.agents.push({
      ref: 'agent:compressor',
      name: 'Portable Compressor',
      description: 'Specialized compressor',
      type: AgentType.SYSTEM,
      toolUseMode: 'direct' as never,
      skillUseMode: 'direct' as never,
      mcpUseMode: 'direct' as never,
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
