import { expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HarnessReconciliationService } from '@/server/lilka/harness/application/services/harness-reconciliation.service';
import { HarnessEventJournal } from '@/server/lilka/harness/domain/services/harness-event-journal.service';
import { HarnessFilesystemStore } from '@/server/lilka/harness/domain/services/harness-filesystem.store';
import { HarnessManifestParser } from '@/server/lilka/harness/domain/services/harness-manifest-parser.service';
import { HarnessMigrationService } from '@/server/lilka/harness/domain/services/harness-migration.service';
import { HarnessSecurityService } from '@/server/lilka/harness/domain/services/harness-security.service';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'lilka-portable-collections-'));
  execFileSync('git', ['init', '-b', 'main'], { cwd: root, stdio: 'ignore' });
  const security = new HarnessSecurityService();
  const fs = new HarnessFilesystemStore(new HarnessManifestParser(security), security);
  const migration = new HarnessMigrationService(fs, new HarnessEventJournal(fs, security));
  const reconcile = new HarnessReconciliationService(fs, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
  return { root, fs, migration, reconcile, snapshot: ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT) };
}

it('writes and reopens project memory scope settings without treating them as memory entries', async () => {
  const f = await fixture();
  try {
    f.snapshot.memories.scopeSetting = { enabled: false, maxContextEntries: 7, config: { mode: 'manual' } };
    await f.migration.migrateV4(f.root, f.snapshot);
    const files = await f.fs.listResourceFiles(f.root);
    const docs = await Promise.all(
      files.map(async (path) => ({ type: path.split('/')[1] === 'memories' ? 'memory' : 'workspace', value: await f.fs.readResource(f.root, path) })),
    );
    const reopened = ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT);
    (f.reconcile as any).projectDocuments(reopened, docs);
    expect(reopened.memories.scopeSetting).toEqual(f.snapshot.memories.scopeSetting);
    expect(reopened.memories.entries).toEqual([]);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});

it('writes and reopens task comments as journal events, preserving execution scope and evidence', async () => {
  const f = await fixture();
  try {
    f.snapshot.tasks.comments = [
      {
        ref: 'task-comment:qa',
        taskRef: 'task:qa',
        authorType: 'user',
        body: 'QA portable feedback',
        evidence: [{ kind: 'file', ref: 'file:qa' }],
        createdAt: '2026-09-05T00:00:00.000Z',
        executionScope: { agencyRef: null, stepVisitId: 'visit-qa', invocationPath: [] },
      },
    ];
    await f.migration.migrateV4(f.root, f.snapshot);
    const reopened = ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT);
    await (f.reconcile as any).projectEvents(f.root, reopened);
    expect(reopened.tasks.comments).toEqual(f.snapshot.tasks.comments);
    await f.migration.migrateV4(f.root, f.snapshot);
    expect(await f.fs.listEventFiles(f.root)).toHaveLength(1);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});

it('writes and reopens workspace metadata from a Git directory without inventing local checkout paths', async () => {
  const f = await fixture();
  try {
    f.snapshot.workspaces.bundles = [{ ref: 'bundle:qa', status: 'ready', schemaVersion: 1, trust: 'untrusted', reviewStatus: 'pending' }];
    await f.migration.migrateV4(f.root, f.snapshot);
    const files = await f.fs.listResourceFiles(f.root);
    const docs = await Promise.all(
      files
        .filter((path) => path.startsWith('resources/workspaces/'))
        .map(async (path) => ({ type: 'workspace', value: await f.fs.readResource(f.root, path) })),
    );
    const reopened = ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT);
    (f.reconcile as any).projectDocuments(reopened, docs);
    expect(reopened.workspaces).toEqual(f.snapshot.workspaces);
    expect(JSON.stringify(docs)).not.toContain(f.root);
    expect(() => execFileSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: f.root, stdio: 'ignore' })).toThrow();
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});

it('writes and reopens a conversation as a single file that preserves tool activity and reopens a trace with execution content', async () => {
  const f = await fixture();
  try {
    f.snapshot.conversations.items = [
      {
        ref: 'conversation:c1',
        title: 'Tooling conversation',
        kind: 'agent',
        surface: 'chat',
        targetRef: 'agent:1',
        targetName: 'Agent',
        pinned: false,
        updatedAt: '2026-09-06T00:02:00.000Z',
        messages: [
          { ref: 'message:m1', role: 'user', content: 'run the tool', input: 'run the tool', output: null, createdAt: '2026-09-06T00:00:00.000Z' },
          {
            ref: 'message:m2',
            role: 'assistant',
            content: 'done',
            input: null,
            output: 'done',
            streamParts: [
              { type: 'tool-call', toolCallId: 't1', toolName: 'shell', input: { command: 'ls' } },
              { type: 'tool-result', toolCallId: 't1', output: { stdout: 'file.txt' } },
            ],
            createdAt: '2026-09-06T00:01:00.000Z',
          },
        ],
      },
    ];
    f.snapshot.tasks.traces = [
      {
        ref: 'trace:tr1',
        taskRef: null,
        conversationRef: 'conversation:c1',
        status: 'completed',
        createdAt: '2026-09-06T00:00:00.000Z',
        completedAt: '2026-09-06T00:02:00.000Z',
        content: [
          { sequence: 1, type: 'tool.call', status: 'completed', toolCallId: 't1', occurredAt: '2026-09-06T00:01:00.000Z', payload: { toolName: 'shell' } },
        ],
      },
    ];
    await f.migration.migrateV4(f.root, f.snapshot);

    // One file per conversation, written directly under events/conversations/.
    const conversationFiles = (await f.fs.listEventFiles(f.root)).filter((path) => path.startsWith('events/conversations/'));
    expect(conversationFiles).toHaveLength(1);
    expect(conversationFiles[0]).toMatch(/^events\/conversations\/c1-[a-f0-9]{16}\.json$/);
    const conversationPath = conversationFiles[0]!;

    const reopened = ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT);
    await (f.reconcile as any).projectEvents(f.root, reopened);

    // Conversation is reopened whole, with tool activity intact.
    expect(reopened.conversations.items).toHaveLength(1);
    const assistant = reopened.conversations.items[0]!.messages[1]!;
    expect(assistant.streamParts?.map((part) => part.type)).toEqual(['tool-call', 'tool-result']);
    // Trace execution content survives the round-trip.
    expect(reopened.tasks.traces[0]!.content?.[0]?.toolCallId).toBe('t1');

    // Rewriting the same conversation overwrites its single file in place.
    await f.migration.migrateV4(f.root, f.snapshot);
    const afterRewrite = (await f.fs.listEventFiles(f.root)).filter((path) => path.startsWith('events/conversations/'));
    expect(afterRewrite).toEqual([conversationPath]);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});

it('redacts secrets and neutralizes credential keys in exported tool activity', async () => {
  const f = await fixture();
  try {
    f.snapshot.conversations.items = [
      {
        ref: 'conversation:c2',
        title: 'Secret-bearing conversation',
        kind: 'agent',
        surface: 'chat',
        targetRef: null,
        targetName: null,
        pinned: false,
        updatedAt: '2026-09-06T00:02:00.000Z',
        messages: [
          {
            ref: 'message:s1',
            role: 'assistant',
            content: 'done',
            input: null,
            output: 'done',
            streamParts: [{ type: 'tool-result', toolCallId: 't1', output: { token: 'sk-verysecretvalue1234567890', note: 'ok' } }],
            createdAt: '2026-09-06T00:01:00.000Z',
          },
        ],
      },
    ];
    // The secret value must never survive into the portable package.
    await f.migration.migrateV4(f.root, f.snapshot);
    const [conversationFile] = (await f.fs.listEventFiles(f.root)).filter((path) => path.startsWith('events/conversations/'));
    const raw = await f.fs.readText(f.root, conversationFile!);
    expect(raw).not.toContain('sk-verysecretvalue1234567890');
    expect(raw).toContain('<redacted>');
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});

it('projects ACP requirements as inert metadata and reopens their stable references', async () => {
  const f = await fixture();
  try {
    f.snapshot.harness.acpProviders = [{ ref: 'acp-provider:00000000-0000-4000-8000-000000000081', name: 'Portable ACP' }];
    await f.migration.migrateV4(f.root, f.snapshot);
    const files = (await f.fs.listResourceFiles(f.root)).filter((path) => path.startsWith('resources/acp-providers/'));
    expect(files).toHaveLength(1);
    const docs = await Promise.all(files.map(async (path) => ({ type: 'acp-provider', value: await f.fs.readResource(f.root, path) })));
    const reopened = ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT);
    (f.reconcile as any).projectDocuments(reopened, docs);
    expect(reopened.harness.acpProviders).toEqual(f.snapshot.harness.acpProviders);
    expect(Object.keys(docs[0]!.value as object).sort()).toEqual(['name', 'ref']);
    expect((await f.fs.readManifest(f.root)).resources['acp-provider']).toHaveLength(1);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});

it('writes and reopens distinct cognitive decision requirements and policy as inert Git Harness documents (CRU-08)', async () => {
  const f = await fixture();
  try {
    const first = '00000000-0000-4000-8000-000000000091';
    const second = '00000000-0000-4000-8000-000000000092';
    f.snapshot.harness.decisionModels = [first, second].map((id) => ({
      ref: `decision-model:${id}`,
      name: id,
      backendKind: 'fake',
      externalModelId: 'same-backend',
    }));
    f.snapshot.harness.agents = ProjectSnapshotSchema.parse({
      ...f.snapshot,
      harness: {
        ...f.snapshot.harness,
        agents: [
          {
            ref: 'agent:router',
            name: 'Router',
            cognitivePolicy: {
              version: 1,
              controller: 'closed',
              routes: {
                tool_selection: {
                  engines: [first, second].map((id) => ({ kind: 'decision', id, ref: `decision-model:${id}` })),
                  fallbackOn: ['error'],
                },
              },
            },
          },
        ],
      },
    }).harness.agents;
    await f.migration.migrateV4(f.root, f.snapshot);
    const files = await f.fs.listResourceFiles(f.root);
    const decisions = files.filter((path) => path.startsWith('resources/decision-models/'));
    expect(decisions).toHaveLength(2);
    const docs = await Promise.all(
      files
        .filter((path) => path.startsWith('resources/agents/') || path.startsWith('resources/decision-models/'))
        .map(async (path) => ({ type: path.startsWith('resources/agents/') ? 'agent' : 'decision-model', value: await f.fs.readResource(f.root, path) })),
    );
    const reopened = ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT);
    (f.reconcile as any).projectDocuments(reopened, docs);
    expect(reopened.harness.decisionModels).toEqual(f.snapshot.harness.decisionModels);
    expect(reopened.harness.agents[0].cognitivePolicy).toEqual(f.snapshot.harness.agents[0].cognitivePolicy);
    expect((await f.fs.readManifest(f.root)).resources['decision-model']).toHaveLength(2);
    expect(JSON.stringify(docs)).not.toContain('config');
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
