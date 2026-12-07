import { expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { PinoLogger } from 'nestjs-pino';
import { GoalCommandService } from '@/server/lilka/goals/domain/services/goal-command.service';
import { GoalFileService } from '@/server/lilka/goals/domain/services/goal-file.service';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';

const conversationId = '00000000-0000-4000-8000-000000000001';
const projectId = '00000000-0000-4000-8000-000000000002';
const logger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as unknown as PinoLogger;

async function harness() {
  const root = await mkdtemp(join(tmpdir(), 'lilka-goal-command-'));
  const goals = new GoalFileService(logger, new PortableFilesystem(), new PortableRootResolver());
  const project = {
    id: projectId,
    localFolderPath: root,
    harnessRepositoryPath: null,
    harnessSharingEnabled: true,
    harnessAdoptionStatus: 'adopted',
  };
  const projects = { findById: async (id: string) => (id === projectId ? project : null) };
  const service = new GoalCommandService(logger, goals, projects as never);
  return { root, goals, project, service };
}

it('starts a goal from /goal and returns the kickoff prompt', async () => {
  const { root, goals, project, service } = await harness();
  try {
    const resolution = await service.resolve({
      prompt: '/goal Ship the checkout fix',
      conversationId,
      conversationKind: ConversationKind.AGENT,
      projectId,
      runId: 'run-1',
      hasExplicitCommand: false,
    });
    expect(resolution?.prompt).toContain('Ship the checkout fix');
    expect(resolution?.displayPrompt).toBe('/goal Ship the checkout fix');
    const goal = await goals.read(project, conversationId);
    expect(goal?.objective).toBe('Ship the checkout fix');
    expect(goal?.lastRunTrigger).toBe('start');

    const conflict = await service
      .resolve({
        prompt: '/goal Another objective',
        conversationId,
        conversationKind: ConversationKind.AGENT,
        projectId,
        runId: 'run-2',
        hasExplicitCommand: false,
      })
      .catch((error) => error);
    expect(conflict).toBeInstanceOf(ConflictException);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('rejects control words, missing objectives and explicit command selections', async () => {
  const { root, service } = await harness();
  try {
    const control = await service
      .resolve({
        prompt: '/goal pause',
        conversationId,
        conversationKind: ConversationKind.AGENT,
        projectId,
        runId: 'run-1',
        hasExplicitCommand: false,
      })
      .catch((error) => error);
    expect(control).toBeInstanceOf(BadRequestException);

    const empty = await service
      .resolve({
        prompt: '/goal',
        conversationId,
        conversationKind: ConversationKind.AGENT,
        projectId,
        runId: 'run-1',
        hasExplicitCommand: false,
      })
      .catch((error) => error);
    expect(empty).toBeInstanceOf(BadRequestException);

    const selected = await service.resolve({
      prompt: '/goal Ship it',
      conversationId,
      conversationKind: ConversationKind.AGENT,
      projectId,
      runId: 'run-1',
      hasExplicitCommand: true,
    });
    expect(selected).toBeNull();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
