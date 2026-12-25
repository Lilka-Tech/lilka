import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { QualityGateEvaluator } from '@/server/lilka/tasks/domain/services/quality-gate-evaluator.service';
import { captureWorkspaceDirtySnapshot, collectWorkspaceEvidence } from '@/server/lilka/tasks/domain/services/station-handoff-evidence.helper';
import { StepPreparationService } from '@/server/lilka/tasks/domain/services/step-preparation.service';
import { StepStateManager } from '@/server/lilka/tasks/domain/services/step-state-manager.service';
import { TaskCancellationHandler } from '@/server/lilka/tasks/domain/services/task-cancellation-handler.service';
import { TaskProgressPublisher } from '@/server/lilka/tasks/domain/services/task-progress-publisher.service';
import { TaskStepTraversalService } from '@/server/lilka/tasks/domain/services/task-step-traversal.service';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import type { ExecutableAgencyStep } from '@/server/lilka/tasks/domain/use-cases/types';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { createPinoLoggerMock } from '../../../../../utils/logger.mock';

const tempDirs: string[] = [];

async function createTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function initGitRepo(dir: string): Promise<void> {
  await ExecHelper.execFile('git', ['init'], { cwd: dir });
  await ExecHelper.execFile('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
  await ExecHelper.execFile('git', ['config', 'user.name', 'Test User'], { cwd: dir });
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe('workspace evidence pre-existing dirty-file baseline separation', () => {
  it('returns an empty snapshot for empty paths, non-git directories, and clean git repos', async () => {
    expect((await captureWorkspaceDirtySnapshot(undefined)).size).toBe(0);
    expect((await captureWorkspaceDirtySnapshot('')).size).toBe(0);

    const nonGitDir = await createTempDir('lilka-baseline-nongit-');
    await writeFile(join(nonGitDir, 'notes.txt'), 'hello\n', 'utf8');
    expect((await captureWorkspaceDirtySnapshot(nonGitDir)).size).toBe(0);

    const cleanRepo = await createTempDir('lilka-baseline-clean-');
    await initGitRepo(cleanRepo);
    await writeFile(join(cleanRepo, 'a.ts'), 'export const a = 1;\n', 'utf8');
    await ExecHelper.execFile('git', ['add', '.'], { cwd: cleanRepo });
    await ExecHelper.execFile('git', ['commit', '-m', 'init'], { cwd: cleanRepo });
    expect((await captureWorkspaceDirtySnapshot(cleanRepo)).size).toBe(0);
  });

  it('records <deleted> and <large> markers when capturing pre-existing dirty files', async () => {
    const gitDir = await createTempDir('lilka-baseline-markers-');
    await initGitRepo(gitDir);
    await writeFile(join(gitDir, 'removed.ts'), 'export const gone = true;\n', 'utf8');
    await ExecHelper.execFile('git', ['add', '.'], { cwd: gitDir });
    await ExecHelper.execFile('git', ['commit', '-m', 'init'], { cwd: gitDir });

    await rm(join(gitDir, 'removed.ts'));
    await writeFile(join(gitDir, 'huge.txt'), 'x'.repeat(600 * 1024), 'utf8');

    const snapshot = await captureWorkspaceDirtySnapshot(gitDir);
    expect(snapshot.get('removed.ts')).toBe('<deleted>');
    expect(snapshot.get('huge.txt')).toBe('<large>');
  });

  it('separates untouched pre-existing dirty files from current task edits and re-includes them once modified', async () => {
    const gitDir = await createTempDir('lilka-baseline-separation-');
    await initGitRepo(gitDir);
    await mkdir(join(gitDir, 'src', '[id]'), { recursive: true });
    await writeFile(join(gitDir, 'a.ts'), 'export const a = 1;\n', 'utf8');
    await writeFile(join(gitDir, 'b.ts'), 'export const b = 1;\n', 'utf8');
    await writeFile(join(gitDir, 'src', '[id]', 'route.ts'), 'export const route = 1;\n', 'utf8');
    await ExecHelper.execFile('git', ['add', '.'], { cwd: gitDir });
    await ExecHelper.execFile('git', ['commit', '-m', 'init'], { cwd: gitDir });

    // Pre-existing dirty work present BEFORE the task starts
    await writeFile(join(gitDir, 'a.ts'), 'export const a = 2; // PRE_EXISTING_A\n', 'utf8');
    await writeFile(join(gitDir, 'src', '[id]', 'route.ts'), 'export const route = 2; // PRE_EXISTING_ROUTE\n', 'utf8');
    await writeFile(join(gitDir, 'pre.test.ts'), 'export const preTest = true; // PRE_EXISTING_UNTRACKED\n', 'utf8');
    await mkdir(join(gitDir, 'wip'), { recursive: true });
    await writeFile(join(gitDir, 'wip', 'pre-dir.ts'), 'export const preDir = true;\n', 'utf8');

    const snapshot = await captureWorkspaceDirtySnapshot(gitDir);
    expect(snapshot.has('a.ts')).toBe(true);
    expect(snapshot.has('src/[id]/route.ts')).toBe(true);
    expect(snapshot.has('pre.test.ts')).toBe(true);
    expect(snapshot.has('wip/pre-dir.ts')).toBe(true);

    // Current task edits b.ts and creates new.ts and wip/new-dir.ts
    await writeFile(join(gitDir, 'b.ts'), 'export const b = 2; // CURRENT_TASK_B\n', 'utf8');
    await writeFile(join(gitDir, 'new.ts'), 'export const created = true; // CURRENT_TASK_NEW\n', 'utf8');
    await writeFile(join(gitDir, 'wip', 'new-dir.ts'), 'export const createdDir = true;\n', 'utf8');

    const evidence = await collectWorkspaceEvidence(gitDir, undefined, {
      preExistingDirtySnapshot: snapshot,
    });
    expect(evidence).not.toBeNull();
    const text = evidence!;

    const preExistingHeader =
      'Pre-existing uncommitted files present BEFORE this task started (untouched during this task — DO NOT flag as out-of-scope or ask to revert):';
    expect(text).toContain(preExistingHeader);
    expect(text.indexOf(preExistingHeader)).toBeLessThan(text.indexOf('Git status:'));

    const [preExistingBlock, restAfterPreExisting] = text.split('\n\nGit status:\n');
    expect(preExistingBlock).toContain('- a.ts');
    expect(preExistingBlock).toContain('- pre.test.ts');
    expect(preExistingBlock).toContain('- src/[id]/route.ts');
    expect(preExistingBlock).toContain('- wip/pre-dir.ts');

    // Untouched pre-existing files must NOT appear in Git status, Untracked files, Diff stat, or Diff
    expect(restAfterPreExisting).not.toContain('a.ts');
    expect(restAfterPreExisting).not.toContain('pre.test.ts');
    expect(restAfterPreExisting).not.toContain('src/[id]/route.ts');
    expect(restAfterPreExisting).not.toContain('wip/pre-dir.ts');
    expect(restAfterPreExisting).not.toContain('PRE_EXISTING_A');
    expect(restAfterPreExisting).not.toContain('PRE_EXISTING_UNTRACKED');

    // Current task files MUST appear in Git status, Diff, and Untracked files/previews
    expect(restAfterPreExisting).toContain('b.ts');
    expect(restAfterPreExisting).toContain('CURRENT_TASK_B');
    expect(restAfterPreExisting).toContain('Untracked files:');
    expect(restAfterPreExisting).toContain('- new.ts');
    expect(restAfterPreExisting).toContain('- wip/new-dir.ts');
    expect(restAfterPreExisting).toContain('CURRENT_TASK_NEW');

    // Even if Planner lists an untouched pre-existing file in handoffArtifacts, its pre-existing diff stays excluded
    const withArtifacts = await collectWorkspaceEvidence(gitDir, undefined, {
      handoffArtifacts: ['a.ts', 'b.ts'],
      preExistingDirtySnapshot: snapshot,
    });
    expect(withArtifacts).not.toBeNull();
    const [, afterPreExistingArtifacts] = withArtifacts!.split('\n\nGit status:\n');
    expect(afterPreExistingArtifacts).not.toContain('PRE_EXISTING_A');
    expect(afterPreExistingArtifacts).toContain('CURRENT_TASK_B');

    // Now modify a.ts again (changing its content hash!) — it must move out of pre-existing and into Diff
    await writeFile(join(gitDir, 'a.ts'), 'export const a = 3; // TASK_TOUCHED_A\n', 'utf8');
    const afterTouch = await collectWorkspaceEvidence(gitDir, undefined, {
      preExistingDirtySnapshot: snapshot,
    });
    expect(afterTouch).not.toBeNull();
    const [preExistingAfterTouch, restAfterTouch] = afterTouch!.split('\n\nGit status:\n');
    expect(preExistingAfterTouch).not.toContain('- a.ts');
    expect(preExistingAfterTouch).toContain('- pre.test.ts');
    expect(restAfterTouch).toContain('a.ts');
    expect(restAfterTouch).toContain('TASK_TOUCHED_A');
    expect(restAfterTouch).toContain('CURRENT_TASK_B');
    expect(restAfterTouch).not.toContain('pre.test.ts');
  });

  it('captures initialWorkspaceBaseline in ExecuteTaskUseCase and passes it to downstream station evidence', async () => {
    const gitDir = await createTempDir('lilka-baseline-usecase-');
    await initGitRepo(gitDir);
    await writeFile(join(gitDir, 'a.ts'), 'export const a = 1;\n', 'utf8');
    await writeFile(join(gitDir, 'b.ts'), 'export const b = 1;\n', 'utf8');
    await ExecHelper.execFile('git', ['add', '.'], { cwd: gitDir });
    await ExecHelper.execFile('git', ['commit', '-m', 'init'], { cwd: gitDir });

    // Pre-existing dirty file before ExecuteTaskUseCase starts
    await writeFile(join(gitDir, 'a.ts'), 'export const a = 99; // WIP_BEFORE_TASK\n', 'utf8');

    const capturedInputs: Array<{ stepId: string; input: string }> = [];
    const logger = createPinoLoggerMock() as any;
    const abortRegistry = {
      register: () => new AbortController(),
      abort: () => {},
      unregister: () => {},
      isTimedOut: () => false,
      refreshTimeout: () => {},
    };
    const liveEvents = {
      registerTaskAgency: () => undefined,
      publishTask: () => undefined,
      publish: () => undefined,
    } as any;
    const eventMapper = {
      stepStarted: () => ({}),
      stepCompleted: () => ({}),
      stepFailed: () => ({}),
      qualityGateResult: () => ({}),
    } as any;
    const messageService = {
      generateStepMessage: async (req: { stepId: string; input: string }) => {
        capturedInputs.push({ stepId: req.stepId, input: req.input });
        if (req.stepId === 'exec') {
          await writeFile(join(gitDir, 'b.ts'), 'export const b = 2; // TASK_CHANGE_B\n', 'utf8');
          return {
            messageId: 'm1',
            output: 'Updated b.ts',
            sendTasks: [{ instruction: 'Review b.ts', targetStepId: 'review', artifacts: ['b.ts'] }],
            usage: { tokensIn: 1, tokensOut: 1, costUsd: 0 },
          };
        }
        return {
          messageId: 'm2',
          output: '{"status":"approved","feedback":"Verified b.ts cleanly"}',
          usage: { tokensIn: 1, tokensOut: 1, costUsd: 0 },
        };
      },
    };
    const agencyService = {
      queryAgencyById: async () => ({
        id: 'line-1',
        name: 'Delivery',
        entryStepId: 'exec',
        steps: [
          { id: 'exec', name: 'Executor', order: 0, agent: { id: 'a1', name: 'Executor' }, allowedNextStepIds: ['review'] },
          {
            id: 'review',
            name: 'QualityReviewer',
            order: 1,
            stepKind: 'quality_gate',
            agent: { id: 'a2', name: 'QualityReviewer' },
            returnStepId: 'exec',
            allowedNextStepIds: ['final'],
          },
          { id: 'final', name: 'Completed', order: 2, stepKind: 'final', allowedNextStepIds: [] },
        ] as ExecutableAgencyStep[],
      }),
    };
    const agencyFinalStepService = {
      ensureTerminalSteps: async () => {},
      resolveFinalStepId: (steps: ExecutableAgencyStep[]) => steps.find((step) => step.stepKind === 'final')?.id ?? null,
      resolveFailStepId: (steps: ExecutableAgencyStep[]) => steps.find((step) => step.stepKind === 'fail')?.id ?? null,
    } as any;
    const publisher = new TaskProgressPublisher(liveEvents, eventMapper);
    const stepPrep = new StepPreparationService();
    const qualityGateEvaluator = new QualityGateEvaluator();
    const traversal = new TaskStepTraversalService(
      messageService as any,
      agencyService as any,
      new TaskCancellationHandler(logger, abortRegistry as any),
      publisher,
      stepPrep,
      new StepStateManager(publisher, abortRegistry as any),
      qualityGateEvaluator,
      agencyFinalStepService,
      logger,
    );

    const task: any = {
      id: 'task-baseline-1',
      type: 'agency',
      status: 'pending',
      agencyId: 'line-1',
      input: 'Update b.ts',
      context: { currentPath: gitDir },
      stepExecutions: [],
    };
    const useCase = new ExecuteTaskUseCase(
      logger,
      {
        findById: async () => ({ ...task }),
        update: async (patch: any) => Object.assign(task, patch),
        updateExecutionState: async (_id: string, status: string, output?: string | null) => {
          task.status = status;
          task.output = output;
        },
        updateExecutionMetrics: async () => {},
      } as any,
      messageService as any,
      agencyService as any,
      { notifyUpdated: async () => {}, notifyCompleted: async () => {}, notifyFailed: async () => {} } as any,
      abortRegistry as any,
      liveEvents,
      qualityGateEvaluator,
      stepPrep,
      traversal,
      agencyFinalStepService,
      { resolveProjectExecutionPath: async () => gitDir } as any,
    );

    await useCase.execute(task.id);

    expect(task.status).toBe('completed');
    const reviewInput = capturedInputs.find((entry) => entry.stepId === 'review')?.input ?? '';
    expect(reviewInput).toContain('Pre-existing uncommitted files present BEFORE this task started');
    const [preExistingBlock, restAfterPreExisting] = reviewInput.split('\n\nGit status:\n');
    expect(preExistingBlock).toContain('- a.ts');
    expect(restAfterPreExisting).not.toContain('WIP_BEFORE_TASK');
    expect(restAfterPreExisting).toContain('TASK_CHANGE_B');
  });
});
