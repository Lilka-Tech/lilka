import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { PortableDatabaseHistoryImporter } from '@/server/lilka/harness/history/portable-database-history-importer.service';
import { PortableDatabaseHistoryProjector } from '@/server/lilka/harness/history/portable-database-history-projector.service';
import { PortableHistoryProjectionService } from '@/server/lilka/harness/history/portable-history-projection.service';
import { PortableHistorySanitizer } from '@/server/lilka/harness/history/portable-history-sanitizer.service';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableConfigurationImportService } from '@/server/lilka/harness/portable-resources/portable-configuration-import.service';
import { PortableConfigurationStore } from '@/server/lilka/harness/portable-resources/portable-configuration-store.service';

async function listAllFiles(root: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(prefix ? join(root, prefix) : root, { withFileTypes: true });
  const output: string[] = [];
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) output.push(...(await listAllFiles(root, rel)));
    else output.push(rel);
  }
  return output.sort();
}

describe('file-first portable history in pure Zed Markdown (.agents as source of truth)', () => {
  let directory: string;
  let root: string;
  let a: DataSource;
  let b: DataSource;
  let filesystem: PortableFilesystem;
  let configImport: PortableConfigurationImportService;
  let projection: PortableHistoryProjectionService;
  const projectA = randomUUID();
  const projectB = randomUUID();
  const conversationId = randomUUID();
  const portableAgentId = randomUUID();
  const agentA = randomUUID();
  const agentB = randomUUID();

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'lilka-sharing-history-'));
    root = join(directory, 'shared');
    await mkdir(root, { recursive: true });
    await writeFile(join(root, 'config.yaml'), 'schema: 1\nproject:\n  name: Shared\nsubprojects: []\n');

    filesystem = new PortableFilesystem();
    configImport = new PortableConfigurationImportService(filesystem);
    const store = new PortableConfigurationStore(filesystem);
    await store.writeAgent(
      root,
      {
        metadata: { id: portableAgentId, name: 'Architect', description: 'Plans architecture', enabled: true },
        systemPrompt: 'Break requirements into testable slices.',
        config: {
          backendRequirements: [],
          modelRequirements: [],
          skillRefs: [],
          mcpRefs: [],
          toolRefs: [],
          skillUseMode: 'progressive',
          mcpUseMode: 'progressive',
          toolUseMode: 'progressive',
          toolExecutionMode: 'sync',
          executionSequence: [],
          generation: {},
        },
      },
      'architect',
    );

    [a, b] = await Promise.all(
      ['a', 'b'].map(async (id) => {
        const db = await new DataSource({ type: 'sqlite', database: join(directory, `${id}.db`) }).initialize();
        for (const sql of [
          'CREATE TABLE project_sync_mapping_entity (entityType TEXT, localId TEXT, harnessRef TEXT, projectId TEXT)',
          'CREATE TABLE agent_entity (id TEXT PRIMARY KEY, name TEXT, scopeProjectId TEXT)',
          'CREATE TABLE agency_entity (id TEXT PRIMARY KEY, name TEXT, entryStepId TEXT, projectId TEXT)',
          'CREATE TABLE step_entity (id TEXT PRIMARY KEY, agencyId TEXT, name TEXT, agentId TEXT, allowedNextStepIds TEXT, parentId TEXT, stepKind TEXT, subAgencyId TEXT)',
          'CREATE TABLE conversation_entity (id TEXT PRIMARY KEY, title TEXT, kind TEXT, surface TEXT, targetId TEXT, parentConversationId TEXT, parentHistoryAccess INTEGER, isSubagent INTEGER, userControlled INTEGER, archived INTEGER, settled INTEGER DEFAULT 0, projectId TEXT, createdAt TEXT, updatedAt TEXT)',
          'CREATE TABLE message_entity (id TEXT PRIMARY KEY, actorUserId TEXT, authorName TEXT, role TEXT, content TEXT, streamParts TEXT, input TEXT, output TEXT, conversationId TEXT, taskId TEXT, stepId TEXT, revisionOfMessageId TEXT, lifecycleStatus TEXT, createdAt TEXT)',
          'CREATE TABLE task_entity (id TEXT PRIMARY KEY, type TEXT, agencyId TEXT, input TEXT, output TEXT, status TEXT, stepExecutions TEXT, completedStepIds TEXT, createdAt TEXT, updatedAt TEXT, spawnedByTaskId TEXT, projectId TEXT)',
          'CREATE TABLE task_comment_entity (id TEXT PRIMARY KEY, taskId TEXT, stepId TEXT, attempt INTEGER, authorType TEXT, authorId TEXT, authorName TEXT, body TEXT, evidence TEXT, createdAt TEXT)',
        ])
          await db.query(sql);
        return db;
      }),
    );

    for (const [db, project, agent] of [
      [a, projectA, agentA],
      [b, projectB, agentB],
    ] as const) {
      await db.query('INSERT INTO agent_entity VALUES (?, ?, ?)', [agent, 'Architect', project]);
      await db.query('INSERT INTO project_sync_mapping_entity VALUES (?, ?, ?, ?)', ['agent', agent, `agent:${portableAgentId}`, project]);
    }
    await a.query(
      'INSERT INTO conversation_entity (id, title, kind, surface, targetId, parentConversationId, archived, settled, projectId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [conversationId, 'Shared conversation', 'agent', 'chat', agentA, null, 0, 1, projectA, '2026-09-19 12:00:00.000', '2026-09-19 12:00:00.000'],
    );
    projection = new PortableHistoryProjectionService(filesystem, new PortableHistorySanitizer());
  });

  afterEach(async () => {
    await Promise.all([a?.destroy(), b?.destroy()]);
    await rm(directory, { recursive: true, force: true });
  });

  const project = (db: DataSource, id: string) => new PortableDatabaseHistoryProjector(db, projection, filesystem, configImport).projectProject(root, id);
  const load = (db: DataSource, id: string) => new PortableDatabaseHistoryImporter(db, filesystem, configImport).importProject(root, id);

  it('writes conversations under agents/{slug}/conversations/{slug}.md in pure Zed Markdown and hydrates another installation cleanly', async () => {
    await a.query('INSERT INTO message_entity (id, role, content, conversationId, lifecycleStatus, createdAt) VALUES (?, ?, ?, ?, ?, ?)', [
      randomUUID(),
      'user',
      JSON.stringify([{ type: 'text', text: 'Inspect the auth module.' }]),
      conversationId,
      'completed',
      '2026-09-19 12:01:00.000',
    ]);
    await a.query('INSERT INTO message_entity (id, role, content, streamParts, conversationId, lifecycleStatus, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      randomUUID(),
      'assistant',
      JSON.stringify([{ type: 'text', text: 'Auth module looks solid.' }]),
      JSON.stringify([
        { type: 'tool-call', toolCallId: 'tc-1', toolName: 'read_file', input: { path: 'src/auth.ts' } },
        { type: 'tool-result', toolCallId: 'tc-1', toolName: 'read_file', output: 'export const ok = true;' },
        { type: 'text', text: 'Auth module looks solid.' },
      ]),
      conversationId,
      'completed',
      '2026-09-19 12:02:00.000',
    ]);

    await project(a, projectA);

    const files = await listAllFiles(root);
    expect(files).toEqual(['agents/architect/agent.md', 'agents/architect/conversations/shared-conversation.md', 'config.yaml']);
    for (const file of files) {
      expect(file).not.toMatch(/\.(?:json|ndjson|lock)$/);
    }

    const markdown = await readFile(join(root, 'agents/architect/conversations/shared-conversation.md'), 'utf8');
    expect(markdown).not.toContain('<!-- dotagents:');
    expect(markdown).toContain('# Shared conversation');
    expect(markdown).toContain('## User');
    expect(markdown).toContain('## Assistant');
    expect(markdown).toContain('**Tool Call: read_file**');
    expect(markdown).toContain('Auth module looks solid.');

    await load(b, projectB);
    expect((await b.query('SELECT id, title, targetId, projectId, settled FROM conversation_entity'))[0]).toEqual({
      id: conversationId,
      title: 'Shared conversation',
      targetId: agentB,
      projectId: projectB,
      settled: 1,
    });
    const messagesB = (await b.query('SELECT role, content FROM message_entity ORDER BY createdAt, id')) as Array<{ role: string; content: string }>;
    expect(messagesB).toHaveLength(2);
    expect(messagesB[0]?.role).toBe('user');
    expect(messagesB[0]?.content).toContain('Inspect the auth module.');
    expect(messagesB[1]?.role).toBe('assistant');
    expect(messagesB[1]?.content).toContain('Auth module looks solid.');

    // Repeated import is idempotent and does not duplicate messages.
    await load(b, projectB);
    expect(await b.query('SELECT id FROM message_entity')).toHaveLength(2);
  });

  it('writes line tasks under lines/{slug}/tasks/{slug}.md in pure Zed Markdown with comments and hydrates into another installation', async () => {
    const taskId = randomUUID();
    const portableAgencyId = randomUUID();
    const agencyA = randomUUID();
    const agencyB = randomUUID();
    const stepId = randomUUID();
    const stepA = randomUUID();
    const stepB = randomUUID();

    const store = new PortableConfigurationStore(filesystem);
    await store.writeLine(
      root,
      {
        metadata: { id: portableAgencyId, name: 'Release Pipeline', description: 'Handles release verification.', version: 1 },
        config: {
          entryStepId: null,
          output: { path: null, format: 'md' },
          steps: [],
        },
      },
      'release-pipeline',
    );

    for (const [db, projectId, localAgency, localStep] of [
      [a, projectA, agencyA, stepA],
      [b, projectB, agencyB, stepB],
    ] as const) {
      await db.query('INSERT INTO agency_entity (id, name, projectId) VALUES (?, ?, ?)', [localAgency, 'Release Pipeline', projectId]);
      await db.query('INSERT INTO project_sync_mapping_entity VALUES (?, ?, ?, ?)', ['agency', localAgency, `agency:${portableAgencyId}`, projectId]);
      await db.query('INSERT INTO project_sync_mapping_entity VALUES (?, ?, ?, ?)', ['step', localStep, `step:${stepId}`, projectId]);
    }

    await a.query('INSERT INTO task_entity (id, type, agencyId, input, output, status, createdAt, updatedAt, projectId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [
      taskId,
      'agency',
      agencyA,
      'Ship release v2',
      'All checks passed',
      'completed',
      '2026-09-19 12:00:00.000',
      '2026-09-19 12:05:00.000',
      projectA,
    ]);
    await a.query(
      'INSERT INTO task_comment_entity (id, taskId, stepId, attempt, authorType, authorId, authorName, body, evidence, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [randomUUID(), taskId, stepA, 1, 'agent', agentA, 'Architect', 'Verified release checklist.', '[]', '2026-09-19 12:04:00.000'],
    );

    await project(a, projectA);

    const taskPath = 'lines/release-pipeline/tasks/ship-release-v2.md';
    const files = await listAllFiles(root);
    expect(files).toContain(taskPath);
    for (const file of files) {
      expect(file).not.toMatch(/\.(?:json|ndjson|lock)$/);
    }

    const taskMarkdown = await readFile(join(root, taskPath), 'utf8');
    expect(taskMarkdown).not.toContain('<!-- dotagents:');
    expect(taskMarkdown).toContain('# Ship release v2');
    expect(taskMarkdown).toContain('## Output');
    expect(taskMarkdown).toContain('All checks passed');
    expect(taskMarkdown).toContain('## Comments');
    expect(taskMarkdown).toContain('Verified release checklist.');

    await load(b, projectB);
    expect((await b.query('SELECT id, agencyId, input, output, status FROM task_entity'))[0]).toEqual({
      id: taskId,
      agencyId: agencyB,
      input: 'Ship release v2',
      output: 'All checks passed',
      status: 'completed',
    });
    const commentsB = (await b.query('SELECT stepId, authorName, body FROM task_comment_entity')) as Array<{
      stepId: string | null;
      authorName: string | null;
      body: string;
    }>;
    expect(commentsB).toHaveLength(1);
    expect(commentsB[0]).toMatchObject({
      stepId: stepB,
      authorName: 'Architect',
      body: 'Verified release checklist.',
    });
  });
});
