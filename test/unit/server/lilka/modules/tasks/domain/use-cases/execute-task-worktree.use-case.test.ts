import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { existsSync, realpathSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitWorktreeService } from '@/server/lilka/tasks/domain/services/git-worktree.service';
import { buildTaskFinalReportFallback } from '@/server/lilka/tasks/domain/services/task-final-report.service';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const logger = createPinoLoggerMock() as any;

const abortRegistry = {
  register: () => new AbortController(),
  abort: () => {},
  unregister: () => {},
  isTimedOut: () => false,
  refreshTimeout: () => {},
} as any;

const createLiveEvents = () =>
  ({
    publishTask: () => {},
    publish: () => {},
    registerTaskAgency: () => {},
  }) as any;

const mockAgencyVersionQuery = { queryByAgency: async () => [] } as any;
const mockQualityGateEvaluator = {} as any;
const mockStepPrep = {} as any;
const mockTaskStepTraversal = {} as any;

async function initGitRepo(): Promise<string> {
  const dir = realpathSync(await mkdtemp(join(tmpdir(), 'lilka-execute-task-worktree-')));
  const bash = new BashAdapter(createPinoLoggerMock() as never);
  await bash.runBashWithArgs('git', ['init', '-b', 'main'], undefined, undefined, dir);
  await bash.runBashWithArgs('git', ['config', 'user.email', 'lilka-test@example.com'], undefined, undefined, dir);
  await bash.runBashWithArgs('git', ['config', 'user.name', 'Lilka Test'], undefined, undefined, dir);
  const bashInDir = new BashAdapter(createPinoLoggerMock() as never);
  await bashInDir.runBashWithArgs('git', ['commit', '--allow-empty', '-m', 'initial commit'], undefined, undefined, dir);
  return dir;
}

/** Builds an ExecuteTaskUseCase wired with a *real* GitWorktreeService/BashAdapter. */
function buildUseCase(options: {
  repoTaskStore: Record<string, any>;
  messageService: any;
  agentCapabilityResolver?: any;
  workspaceLineages?: any;
}): ExecuteTaskUseCase {
  const { repoTaskStore, messageService, agentCapabilityResolver, workspaceLineages } = options;
  const taskFinalReportService = {
    generateFinalReport: async (input: any) => buildTaskFinalReportFallback(input),
  };
  const repo = {
    findById: async (id: string) => (repoTaskStore[id] ? { ...repoTaskStore[id] } : null),
    update: async (input: any) => {
      repoTaskStore[input.id] = { ...repoTaskStore[input.id], ...input };
      return { ...repoTaskStore[input.id] };
    },
    updateExecutionState: async (id: string, status: string, output?: string | null) => {
      repoTaskStore[id].status = status;
      if (output !== undefined) repoTaskStore[id].output = output;
    },
    updateExecutionMetrics: async () => {},
  } as any;

  return new ExecuteTaskUseCase(
    logger,
    repo,
    messageService,
    {} as any,
    { notifyUpdated: async () => {}, notifyCompleted: async () => {}, notifyFailed: async () => {} } as any,
    abortRegistry,
    createLiveEvents(),
    mockAgencyVersionQuery,
    mockQualityGateEvaluator,
    mockStepPrep,
    mockTaskStepTraversal,
    undefined,
    undefined,
    new GitWorktreeService(new BashAdapter(createPinoLoggerMock() as never), createPinoLoggerMock() as never),
    taskFinalReportService as any,
    agentCapabilityResolver ?? ({ hasGithubPrCapableMcp: async () => false } as any),
    undefined,
    workspaceLineages,
  );
}

/** Simulates an agent that edits a file inside whatever cwd it is given (the worktree path). */
function createWritingMessageService(marker: string, options?: { commit?: boolean }) {
  const commit = options?.commit ?? true;
  const calls: any[] = [];
  return {
    calls,
    generateStepMessage: async (input: any) => {
      calls.push(input);
      const cwd = input.context?.currentPath;
      if (cwd) {
        const fileName = `${marker}-${calls.length}.txt`;
        const bash = new BashAdapter(createPinoLoggerMock() as never);
        await bash.runBash(`node -e "require('fs').writeFileSync('${fileName}', 'from ${marker}')"`, undefined, undefined, cwd);
        if (commit) {
          await bash.runBashWithArgs('git', ['add', '.'], undefined, undefined, cwd);
          await bash.runBashWithArgs('git', ['commit', '-m', `${marker} commit`], undefined, undefined, cwd);
        }
      }
      return { messageId: `m-${calls.length}`, output: `output from ${marker}` };
    },
  };
}

/** @deprecated use createWritingMessageService */
function createCommittingMessageService(marker: string) {
  return createWritingMessageService(marker, { commit: true });
}

describe('ExecuteTaskUseCase with useWorktree', () => {
  let repoPath: string;
  let repoTaskStore: Record<string, any>;

  beforeEach(async () => {
    repoPath = await initGitRepo();
    repoTaskStore = {};
  });

  afterEach(async () => {
    await rm(repoPath, { recursive: true, force: true });
  });

  function seedTask(overrides: Record<string, unknown>) {
    const task = {
      id: 'wt-task-1',
      status: 'pending',
      type: 'agent',
      agentId: 'agent-1',
      input: 'do something',
      output: null,
      context: { currentPath: repoPath },
      useWorktree: true,
      worktreeBaseBranch: 'main',
      worktreeCompletionAction: 'none',
      prAgentId: null,
      stepExecutions: [],
      ...overrides,
    };
    repoTaskStore[task.id] = task;
    return task;
  }

  it('creates the worktree under .lilka-worktrees with a deterministic branch, and threads context.currentPath to the worktree for the agent call', async () => {
    const msgService = createCommittingMessageService('none-case');
    seedTask({ worktreeCompletionAction: 'none' });
    const useCase = buildUseCase({ repoTaskStore, messageService: msgService });

    await useCase.execute('wt-task-1');

    expect(msgService.calls).toHaveLength(1);
    expect(msgService.calls[0].context.currentPath).toBe(join(repoPath, '.lilka-worktrees', 'wt-task-1'));
    expect(msgService.calls[0].context.worktree).toEqual({
      repoPath,
      worktreePath: join(repoPath, '.lilka-worktrees', 'wt-task-1'),
      branch: `lilka/task-${'wt-task-1'.slice(0, 8)}`,
      baseBranch: 'main',
      taskId: 'wt-task-1',
    });

    const saved = repoTaskStore['wt-task-1'];
    const worktreePath = join(repoPath, '.lilka-worktrees', 'wt-task-1');
    expect(saved.status).toBe('completed');
    expect(saved.worktreeBranch).toBe(`lilka/task-${'wt-task-1'.slice(0, 8)}`);
    expect(saved.worktreePath).toBeNull();
    expect(saved.worktreeHeadSha).toBeString();
    expect(saved.agentFinalReport).toContain('# Relatório final da task');
    expect(saved.worktreePersistedAt).toBeTruthy();
    expect(saved.output).toContain('output from none-case');
    expect(saved.output).toContain(`[Lilka] Alterações disponíveis na branch "${saved.worktreeBranch}"`);

    // Worktree directory removed, but the branch (with its commit) survives for manual follow-up.
    expect(existsSync(worktreePath)).toBe(false);
    const bash = new BashAdapter(createPinoLoggerMock() as never);
    const branchList = await bash.runBashWithArgs('git', ['branch', '--list', saved.worktreeBranch], undefined, undefined, repoPath);
    expect(branchList).toContain(saved.worktreeBranch);
  });

  it('merge_local merges the worktree branch into the base branch and removes the worktree', async () => {
    const msgService = createCommittingMessageService('merge-case');
    seedTask({ worktreeCompletionAction: 'merge_local' });
    const useCase = buildUseCase({ repoTaskStore, messageService: msgService });

    await useCase.execute('wt-task-1');

    const saved = repoTaskStore['wt-task-1'];
    const worktreePath = join(repoPath, '.lilka-worktrees', 'wt-task-1');
    expect(saved.status).toBe('completed');
    expect(saved.worktreePath).toBeNull();
    expect(existsSync(worktreePath)).toBe(false);

    const bash = new BashAdapter(createPinoLoggerMock() as never);
    const log = await bash.runBashWithArgs('git', ['log', '--oneline', '-5'], undefined, undefined, repoPath);
    expect(log).toContain('merge-case commit');
    const currentBranch = await bash.runBashWithArgs('git', ['rev-parse', '--abbrev-ref', 'HEAD'], undefined, undefined, repoPath);
    expect(currentBranch.trim()).toBe('main');
  });

  it('preserves the worktree branch and completes when the merge destination has local changes', async () => {
    const msgService = createCommittingMessageService('dirty-destination-case');
    seedTask({ worktreeCompletionAction: 'merge_local' });
    await writeFile(join(repoPath, 'local-only.txt'), 'do not overwrite\n');
    const useCase = buildUseCase({ repoTaskStore, messageService: msgService });

    await useCase.execute('wt-task-1');

    const saved = repoTaskStore['wt-task-1'];
    expect(saved.status).toBe('completed');
    expect(saved.output).toContain('árvore de destino tem alterações locais');
    expect(saved.output).toContain(saved.worktreeBranch);

    const bash = new BashAdapter(createPinoLoggerMock() as never);
    const mainLog = await bash.runBashWithArgs('git', ['log', '--oneline', '-5'], undefined, undefined, repoPath);
    expect(mainLog).not.toContain('dirty-destination-case commit');
    const branchLog = await bash.runBashWithArgs('git', ['log', '--oneline', '-5', saved.worktreeBranch], undefined, undefined, repoPath);
    expect(branchLog).toContain('dirty-destination-case commit');
  });

  it('open_pr delegates to the PR-capable agent via generateStepMessage when a GitHub MCP is available', async () => {
    const msgService = createCommittingMessageService('pr-case');
    seedTask({ worktreeCompletionAction: 'open_pr', prAgentId: 'pr-agent-1' });
    const agentCapabilityResolver = { hasGithubPrCapableMcp: async (agentId: string) => agentId === 'pr-agent-1' };
    const useCase = buildUseCase({ repoTaskStore, messageService: msgService, agentCapabilityResolver });

    await useCase.execute('wt-task-1');

    const saved = repoTaskStore['wt-task-1'];
    expect(saved.status).toBe('completed');
    // First call is the agent doing the actual work, second call is the PR-opening request.
    expect(msgService.calls).toHaveLength(2);
    const prCall = msgService.calls[1];
    expect(prCall.agentId).toBe('pr-agent-1');
    expect(prCall.stepName).toBe('Abrir Pull Request');
    expect(prCall.input).toContain(saved.worktreeBranch);
    expect(prCall.input).toContain('main');
    expect(existsSync(join(repoPath, '.lilka-worktrees', 'wt-task-1'))).toBe(false);
  });

  it('persists uncommitted worktree changes during finalization', async () => {
    const msgService = createWritingMessageService('uncommitted-case', { commit: false });
    seedTask({ worktreeCompletionAction: 'none' });
    const useCase = buildUseCase({ repoTaskStore, messageService: msgService });

    await useCase.execute('wt-task-1');

    const saved = repoTaskStore['wt-task-1'];
    expect(saved.status).toBe('completed');
    expect(saved.worktreePath).toBeNull();
    expect(saved.worktreeHeadSha).toBeString();
    expect(saved.agentFinalReport).toContain('commit criado para mudanças pendentes');

    const bash = new BashAdapter(createPinoLoggerMock() as never);
    const log = await bash.runBashWithArgs('git', ['log', '--oneline', '-5', saved.worktreeBranch], undefined, undefined, repoPath);
    expect(log).toContain('persist uncommitted changes');
    const show = await bash.runBashWithArgs('git', ['show', '--name-only', '--format=%H', saved.worktreeHeadSha], undefined, undefined, repoPath);
    expect(show).toContain('uncommitted-case-1.txt');
  });

  it('open_pr appends a manual-follow-up warning when no GitHub-capable agent is found', async () => {
    const msgService = createCommittingMessageService('pr-missing-mcp-case');
    seedTask({ worktreeCompletionAction: 'open_pr', prAgentId: 'pr-agent-without-mcp' });
    const agentCapabilityResolver = { hasGithubPrCapableMcp: async () => false };
    const useCase = buildUseCase({ repoTaskStore, messageService: msgService, agentCapabilityResolver });

    await useCase.execute('wt-task-1');

    const saved = repoTaskStore['wt-task-1'];
    expect(saved.status).toBe('completed');
    // Only the initial agent-work call happened; no PR-opening call was made.
    expect(msgService.calls).toHaveLength(1);
    expect(saved.output).toContain('nenhum agente com MCP de GitHub disponível');
    expect(existsSync(join(repoPath, '.lilka-worktrees', 'wt-task-1'))).toBe(false);
  });

  it('records an immutable revision, integrates it automatically, and retains the worktree for attribution', async () => {
    const msgService = createWritingMessageService('lineage-case', { commit: false });
    seedTask({ worktreeCompletionAction: 'merge_local', workspaceStrategy: 'new' });
    const bash = new BashAdapter(createPinoLoggerMock() as never);
    const baseSha = (await bash.runBashWithArgs('git', ['rev-parse', 'HEAD'], undefined, undefined, repoPath)).trim();
    const calls: any[] = [];
    const workspaceLineages = {
      prepareTaskWorkspace: async () => ({
        lineage: { id: 'lineage-1' },
        strategy: 'new',
        baseSha,
        destinationBranch: 'main',
      }),
      registerWorktree: async (...args: unknown[]) => calls.push(['register', ...args]),
      recordRevision: async (input: any) => {
        calls.push(['revision', input]);
        return { id: 'revision-1' };
      },
    };
    const useCase = buildUseCase({ repoTaskStore, messageService: msgService, workspaceLineages });

    await useCase.execute('wt-task-1');

    const saved = repoTaskStore['wt-task-1'];
    const worktreePath = join(repoPath, '.lilka-worktrees', 'wt-task-1');
    expect(saved.status).toBe('completed');
    expect(saved.taskRevisionId).toBe('revision-1');
    expect(saved.worktreePath).toBe(worktreePath);
    expect(existsSync(worktreePath)).toBe(true);
    expect(saved.output).toContain('integrada automaticamente');
    const mainLog = await bash.runBashWithArgs('git', ['log', '--oneline', '-5'], undefined, undefined, repoPath);
    expect(mainLog).not.toContain('persist uncommitted changes');
    expect(calls.some(([kind]) => kind === 'revision')).toBe(true);
  });
});
