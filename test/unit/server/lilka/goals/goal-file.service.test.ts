import { expect, it } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConflictException } from '@nestjs/common';
import type { PinoLogger } from 'nestjs-pino';
import { GoalFileService } from '@/server/lilka/goals/domain/services/goal-file.service';
import { parseGoalMarkdown, serializeGoalMarkdown } from '@/server/lilka/goals/domain/services/goal-markdown.codec';
import type { GoalDocument } from '@/server/lilka/goals/domain/types/goal.types';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';

const project = (root: string) => ({ localFolderPath: root, harnessRepositoryPath: null });
const logger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as unknown as PinoLogger;
const conversationId = '00000000-0000-4000-8000-000000000001';

function document(): GoalDocument {
  return {
    id: '00000000-0000-4000-8000-000000000010',
    conversationId,
    objective: 'Reduce p95 latency below 120 ms\nwithout regressing the correctness tests.',
    status: 'active',
    completed: false,
    createdAt: '2026-12-02T12:00:00.000Z',
    updatedAt: '2026-12-02T12:00:00.000Z',
    completedAt: null,
    turns: 0,
    lastRunId: null,
    lastRunTrigger: null,
    pauseReason: null,
    lastTurn: null,
    body: '# Progress',
  };
}

it('round-trips goal frontmatter and normalizes the completed mark', () => {
  const parsed = parseGoalMarkdown(serializeGoalMarkdown(document()));
  expect(parsed.objective).toContain('p95 latency');
  expect(parsed.status).toBe('active');
  expect(parsed.completed).toBe(false);

  const completed = parseGoalMarkdown(serializeGoalMarkdown({ ...document(), status: 'completed' }));
  expect(completed.completed).toBe(true);
  expect(completed.status).toBe('completed');

  const legacyMark = parseGoalMarkdown(serializeGoalMarkdown({ ...document(), completed: true }));
  expect(legacyMark.status).toBe('completed');
  expect(legacyMark.completed).toBe(true);
});

it('writes, updates, records turns and lists goal files inside .agents/conversations', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-goal-file-'));
  const service = new GoalFileService(logger, new PortableFilesystem(), new PortableRootResolver());
  try {
    const created = await service.create({ project: project(root), conversationId, objective: 'Ship the checkout fix', runId: 'run-1' });
    expect(created.status).toBe('active');
    expect(created.lastRunTrigger).toBe('start');

    const path = join(root, '.agents', 'conversations', conversationId, 'goal.md');
    const source = await readFile(path, 'utf8');
    expect(source).toContain('lilka-resource: goal');
    expect(source).toContain('status: active');

    const recorded = await service.recordTurn({
      project: project(root),
      conversationId,
      runId: 'run-1',
      status: 'completed',
      trigger: 'start',
      toolActivity: true,
      outcome: 'continue',
    });
    expect(recorded?.turns).toBe(1);
    expect(recorded?.body).toContain('## Turn 1');

    const completed = await service.updateStatus({
      project: project(root),
      conversationId,
      status: 'completed',
      evidence: 'checkout benchmark passed',
    });
    expect(completed?.status).toBe('completed');
    expect(completed?.completed).toBe(true);
    expect(completed?.body).toContain('checkout benchmark passed');

    const [listed] = await service.list(project(root), 'completed');
    expect(listed?.conversationId).toBe(conversationId);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('refuses to replace an unfinished goal but replaces a completed one', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-goal-replace-'));
  const service = new GoalFileService(logger, new PortableFilesystem(), new PortableRootResolver());
  try {
    await service.create({ project: project(root), conversationId, objective: 'First goal', runId: 'run-1' });
    const failure = await service.create({ project: project(root), conversationId, objective: 'Second goal', runId: 'run-2' }).catch((error) => error);
    expect(failure).toBeInstanceOf(ConflictException);
    await service.updateStatus({ project: project(root), conversationId, status: 'completed' });
    const replaced = await service.create({ project: project(root), conversationId, objective: 'Second goal', runId: 'run-3' });
    expect(replaced.objective).toBe('Second goal');
    expect(replaced.status).toBe('active');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
