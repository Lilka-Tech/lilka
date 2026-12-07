import { expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PinoLogger } from 'nestjs-pino';
import { GoalContinuationService } from '@/server/lilka/goals/domain/services/goal-continuation.service';
import { GoalFileService } from '@/server/lilka/goals/domain/services/goal-file.service';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import { ConversationRunSettlementBus } from '@/server/shared/modules/runtime/conversation-run-settlement.bus';

const conversationId = '00000000-0000-4000-8000-000000000001';
const project = {
  id: '00000000-0000-4000-8000-000000000002',
  localFolderPath: '',
  harnessRepositoryPath: null,
  harnessSharingEnabled: true,
  harnessAdoptionStatus: 'adopted',
};
const logger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as unknown as PinoLogger;

async function waitFor(predicate: () => boolean | Promise<boolean>, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await predicate())) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function settlement(input: { runId: string; status?: 'completed' | 'error' | 'cancelled'; toolActivity?: boolean }) {
  return {
    conversationId,
    runId: input.runId,
    status: input.status ?? ('completed' as const),
    errorCode: null,
    toolActivity: input.toolActivity ?? true,
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
  };
}

it('continues automatic goal turns, pauses on no-progress, and stops on completion', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-goal-loop-'));
  const goals = new GoalFileService(logger, new PortableFilesystem(), new PortableRootResolver());
  const settlements = new ConversationRunSettlementBus();
  const starts: Array<{ conversationId: string; agentId: string; userPrompt: string; lifecycleTrigger?: string }> = [];
  const resume = {
    start: async (input: { conversationId: string; agentId: string; userPrompt: string; lifecycleTrigger?: string }) => {
      starts.push(input);
      return [{ runId: `run-${starts.length + 1}` }, null] as const;
    },
    queryActive: async () => null,
  };
  const contexts = { resolve: async () => ({ project: { ...project, localFolderPath: root }, conversation: { id: conversationId }, agentId: 'agent-1' }) };
  const projects = { findAll: async () => [{ ...project, localFolderPath: root }] };
  const service = new GoalContinuationService(
    logger,
    settlements,
    resume as never,
    goals,
    contexts as never,
    projects as never,
    { nodeEnv: 'test', goalBootResumeEnabled: false } as never,
  );
  service.onApplicationBootstrap();
  try {
    await goals.create({ project: { ...project, localFolderPath: root }, conversationId, objective: 'Ship the checkout fix', runId: 'run-1' });

    settlements.publish(settlement({ runId: 'run-1', toolActivity: true }));
    await waitFor(() => starts.length === 1);
    await waitFor(async () => (await goals.read({ ...project, localFolderPath: root }, conversationId))?.lastRunId === 'run-2');
    expect(starts[0]?.lifecycleTrigger).toBe('goal');
    expect(starts[0]?.userPrompt).toContain('Ship the checkout fix');
    expect((await goals.read({ ...project, localFolderPath: root }, conversationId))?.lastRunId).toBe('run-2');

    settlements.publish(settlement({ runId: 'run-2', toolActivity: false }));
    await waitFor(async () => (await goals.read({ ...project, localFolderPath: root }, conversationId))?.status === 'paused');
    expect(starts.length).toBe(1);

    const resumed = await goals.updateStatus({ project: { ...project, localFolderPath: root }, conversationId, status: 'active' });
    expect(resumed?.status).toBe('active');
    service.resumeIfIdle(conversationId);
    await waitFor(() => starts.length === 2);
    expect(starts[1]?.lifecycleTrigger).toBe('goal');

    await goals.updateStatus({ project: { ...project, localFolderPath: root }, conversationId, status: 'completed' });
    settlements.publish(settlement({ runId: 'run-3', toolActivity: true }));
    await waitFor(async () => (await goals.read({ ...project, localFolderPath: root }, conversationId))?.status === 'completed');
    expect(starts.length).toBe(2);
  } finally {
    service.onApplicationShutdown();
    await rm(root, { recursive: true, force: true });
  }
});
