import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { lstat, mkdir, readFile, realpath, rm, symlink, unlink } from 'node:fs/promises';
import { basename, join, relative, resolve } from 'node:path';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { updateConversationState } from '@/server/lilka/conversations/domain/services/update-conversation-state';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectWorkspaceSnapshotRepository } from '@/server/lilka/projects/domain/repositories/project-workspace-snapshot.repository';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { parseGitRepositoryBranchListing, sanitizeGitBranchName } from '@/server/shared/helpers/git-branch.helper';
import { inspectGitWorkspace, isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import { writeWorkspaceBundleManifest } from '@/server/shared/helpers/workspace-bundle.helper';
import type { UUID } from '@/server/shared/types/uuid';
import type { FileChangeEntry, FileChangeStatus } from '../file-change.types';
import type {
  CreateManagedWorktreeInput,
  CreateProjectWorktreeInput,
  ManagedWorktreeCleanupResult,
  SetOwnerWorkspaceInput,
  WorkspaceRequest,
  WorkspaceSelection,
  WorkspaceSelectionMember,
  WorktreeDescriptor,
} from '../workspace-selection';
import { DiffParserService } from './diff-parser.service';

const GIT_TIMEOUT_MS = 10_000;
/** Per-file diff buffer; repo-wide `git diff` can exceed the default 1MB exec limit. */
const GIT_FILE_DIFF_MAX_BUFFER = 8 * 1024 * 1024;
const GIT_DIFF_CONCURRENCY = 4;

async function mapGitDiffs<T>(items: T[], readDiff: (item: T) => Promise<string>): Promise<string[]> {
  const results: string[] = [];
  for (let offset = 0; offset < items.length; offset += GIT_DIFF_CONCURRENCY) {
    results.push(...(await Promise.all(items.slice(offset, offset + GIT_DIFF_CONCURRENCY).map(readDiff))));
  }
  return results;
}

const UNTRACKED_PREVIEW_MAX_LINES = 500;

@Injectable()
export class WorktreeService {
  constructor(
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    @InjectRepository(ConversationEntity) private readonly conversations: Repository<ConversationEntity>,
    @InjectRepository(TaskEntity) private readonly tasks: Repository<TaskEntity>,
    private readonly diffParser: DiffParserService,
    @Optional() private readonly workspaceSnapshots?: ProjectWorkspaceSnapshotRepository,
  ) {}

  async listImportedLineages(projectId: string) {
    if (!(await this.projects.findOneBy({ id: projectId }))) throw new NotFoundException('Projeto não encontrado.');
    const snapshot = await this.workspaceSnapshots?.snapshot(projectId);
    return (snapshot?.lineages ?? []).map((lineage) => {
      const bundle = snapshot?.bundles.find((item) => item.ref === lineage.bundleRef);
      return {
        ref: lineage.ref,
        repositoryRelativePath: lineage.repositoryRelativePath,
        destinationBranch: lineage.destinationBranch,
        headSha: lineage.continuationHeadSha || lineage.baseSha,
        reviewed:
          lineage.trust === 'trusted' &&
          lineage.reviewStatus === 'approved' &&
          bundle?.trust === 'trusted' &&
          bundle.reviewStatus === 'approved' &&
          bundle.schemaVersion === 1,
      };
    });
  }

  async openImportedLineage(projectId: string, lineageRef: string): Promise<WorkspaceSelection> {
    const { root, repositories } = await this.projectRepositories(projectId);
    const lineage = (await this.listImportedLineages(projectId)).find((item) => item.ref === lineageRef);
    if (!lineage || !this.workspaceSnapshots) throw new NotFoundException('Workspace importado não encontrado neste projeto.');
    if (!lineage.reviewed) throw new BadRequestException('Revise e aprove o workspace e seu bundle antes de abrir.');
    if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(lineage.headSha)) throw new BadRequestException('A revisão importada não possui um commit válido.');
    const repositoryPath = await this.workspaceSnapshots.resolveRepositoryPath(root, lineage.repositoryRelativePath);
    if (!repositories.includes(repositoryPath)) throw new BadRequestException('O repositório importado não pertence ao projeto.');
    // Imported metadata never fetches remote objects or resets a local checkout.
    await this.assertBranch(repositoryPath, lineage.headSha);
    const current = await this.currentSelection(projectId);
    const worktrees = await this.listRepositoryWorktrees(repositoryPath);
    const matchingBranch = worktrees.find((item) => item.branch === lineage.destinationBranch);
    let selected: WorkspaceSelectionMember;
    if (matchingBranch && (await this.runGit(matchingBranch.worktreePath, ['rev-parse', 'HEAD'])).trim() === lineage.headSha) {
      selected = { ...matchingBranch, repositoryRelativePath: normalizeRelative(relative(root, repositoryPath)) };
    } else {
      const identity = createHash('sha256').update(lineageRef).digest('hex').slice(0, 16);
      selected = await this.createManagedWorktree({
        projectId,
        ownerKind: 'task',
        ownerId: `import-${projectId}-${identity}`,
        repositoryPath,
        baseBranch: lineage.headSha,
      });
    }
    if ((await this.runGit(selected.worktreePath, ['rev-parse', 'HEAD'])).trim() !== lineage.headSha) {
      throw new BadRequestException('O worktree local avançou para outra revisão. Seus arquivos foram preservados.');
    }
    if (current.members.find((item) => item.repositoryPath === repositoryPath)?.worktreePath === selected.worktreePath) return current;
    return this.setProjectSelection(projectId, {
      version: 1,
      members: current.members.map((item) => (item.repositoryPath === repositoryPath ? selected : item)),
    });
  }

  async listProjectWorktrees(projectId: string) {
    const { project, root, repositories } = await this.projectRepositories(projectId, true);
    if (!repositories.length) return { repositories: [], selection: null, workspacePath: root };
    const assignments = await this.assignments(projectId);
    const repositoryWorktrees = new Map(
      await Promise.all(repositories.map(async (repositoryPath) => [repositoryPath, await this.listRepositoryWorktrees(repositoryPath)] as const)),
    );
    const effectiveSelection = await this.reconcileSelection(root, repositories, project.workspaceSelection, repositoryWorktrees);
    return {
      repositories: await Promise.all(
        repositories.map(async (repositoryPath) => {
          const worktrees = repositoryWorktrees.get(repositoryPath) ?? [];
          const branches = await this.listRepositoryBranches(repositoryPath);
          return {
            repositoryPath,
            repositoryRelativePath: normalizeRelative(relative(root, repositoryPath)),
            branches,
            worktrees: await Promise.all(
              worktrees.map(async (worktree) => ({
                ...worktree,
                ...(() => {
                  const source =
                    effectiveSelection.members.find((member) => member.worktreePath === worktree.worktreePath && member.baseBranch) ??
                    assignments.find((member) => member.worktreePath === worktree.worktreePath && member.baseBranch);
                  return source ? { baseBranch: source.baseBranch, baseSha: source.baseSha, createdAt: source.createdAt } : {};
                })(),
                repositoryRelativePath: normalizeRelative(relative(root, repositoryPath)),
                assignedTo: assignments
                  .filter((assignment) => assignment.worktreePath === worktree.worktreePath)
                  .map(({ kind, id, label }) => ({ kind, id, label })),
                clean: worktree.isMain
                  ? undefined
                  : await this.worktreeState(worktree.worktreePath).then(
                      (state) => state.clean,
                      () => undefined,
                    ),
              })),
            ),
          };
        }),
      ),
      selection: effectiveSelection,
      workspacePath: await this.resolveExecutionPath('task', `project-${projectId}`, effectiveSelection),
    };
  }

  async defaultSelection(projectId: string): Promise<WorkspaceSelection> {
    const { root, repositories } = await this.projectRepositories(projectId);
    return {
      version: 1,
      members: await Promise.all(
        repositories.map(async (repositoryPath) => {
          const worktrees = await this.listRepositoryWorktrees(repositoryPath);
          const main = worktrees.find((entry) => entry.isMain) ?? worktrees[0];
          if (!main) throw new Error(`Nenhum checkout Git encontrado para ${repositoryPath}.`);
          return { ...main, repositoryRelativePath: normalizeRelative(relative(root, repositoryPath)) };
        }),
      ),
    };
  }

  async currentSelection(projectId: string): Promise<WorkspaceSelection> {
    const { project, root, repositories } = await this.projectRepositories(projectId, true);
    const selection = await this.reconcileSelection(root, repositories, project.workspaceSelection);
    await this.validateSelection(projectId, selection);
    return selection;
  }

  /** Recover stale selection pointers without changing persisted history or deleting checkouts. */
  private async reconcileSelection(
    root: string,
    repositories: string[],
    stored?: WorkspaceSelection | null,
    knownWorktrees?: Map<string, Awaited<ReturnType<WorktreeService['listRepositoryWorktrees']>>>,
  ): Promise<WorkspaceSelection> {
    return {
      version: 1,
      members: await Promise.all(
        repositories.map(async (repositoryPath) => {
          const available = knownWorktrees?.get(repositoryPath) ?? (await this.listRepositoryWorktrees(repositoryPath));
          const candidates = stored?.members.filter((member) => canonicalPath(member.repositoryPath) === repositoryPath) ?? [];
          const saved = candidates.find((member) => available.some((worktree) => worktree.worktreePath === canonicalPath(member.worktreePath)));
          const live =
            (saved && available.find((worktree) => worktree.worktreePath === canonicalPath(saved.worktreePath))) ??
            available.find((worktree) => worktree.isMain) ??
            available[0];
          if (!live) throw new BadRequestException(`Nenhum checkout Git disponível para ${repositoryPath}.`);
          return { ...saved, ...live, repositoryRelativePath: normalizeRelative(relative(root, repositoryPath)) };
        }),
      ),
    };
  }

  async resolveRequest(input: {
    projectId: string;
    ownerKind: 'conversation' | 'task';
    ownerId: string;
    request: WorkspaceRequest;
    fallback?: WorkspaceSelection | null;
  }): Promise<WorkspaceSelection> {
    const current = input.fallback ?? (await this.currentSelection(input.projectId));
    if (input.request.mode === 'current') return structuredClone(current);
    const requestedBases = input.request.baseBranches ?? {};
    const requestedNames = input.request.branchNames ?? {};
    return this.createManagedSelection({
      projectId: input.projectId,
      ownerKind: input.ownerKind,
      ownerId: input.ownerId,
      baseBranches: Object.fromEntries(
        current.members.map((member) => [member.repositoryPath, requestedBases[member.repositoryPath] ?? requestedBases['*'] ?? member.branch]),
      ),
      branchNames: Object.fromEntries(
        current.members
          .map((member) => [member.repositoryPath, requestedNames[member.repositoryPath] ?? requestedNames['*']] as const)
          .filter((entry): entry is [string, string] => Boolean(entry[1])),
      ),
      fallback: current,
    });
  }

  async setProjectSelection(projectId: string, selection: WorkspaceSelection): Promise<WorkspaceSelection> {
    await this.validateSelection(projectId, selection);
    // Keep creation ancestry when this project later switches back to its main
    // checkout, even for worktrees that have no conversation/task owner.
    await Promise.all(
      selection.members
        .filter((member) => member.baseBranch && !member.detached)
        .map((member) =>
          this.runGit(member.repositoryPath, [
            'config',
            '--local',
            `branch.${member.branch}.lilkaOrigin`,
            JSON.stringify({
              baseBranch: member.baseBranch,
              baseSha: member.baseSha,
              createdAt: member.createdAt,
            }),
          ]),
        ),
    );
    const updated = await this.projects.update(projectId, { workspaceSelection: selection });
    if (!updated.affected) throw new NotFoundException('Projeto não encontrado.');
    return selection;
  }

  async getOwnerSelection(input: { kind: 'conversation' | 'task'; id: string }): Promise<WorkspaceSelection | null> {
    if (input.kind === 'conversation') return (await this.conversations.findOneBy({ id: input.id as UUID }))?.workspaceSelection ?? null;
    return (await this.tasks.findOneBy({ id: input.id }))?.workspaceSelection ?? null;
  }

  async setOwnerSelection(input: SetOwnerWorkspaceInput): Promise<WorkspaceSelection> {
    const owner = input.kind === 'conversation' ? await this.conversations.findOneBy({ id: input.id as UUID }) : await this.tasks.findOneBy({ id: input.id });
    if (!owner) throw new NotFoundException(input.kind === 'conversation' ? 'Conversa não encontrada.' : 'Task não encontrada.');
    if (!owner.projectId) throw new BadRequestException('O item não pertence a um projeto.');
    await this.validateSelection(owner.projectId, input.selection);
    if (input.kind === 'conversation') await updateConversationState(this.conversations, input.id, { workspaceSelection: input.selection });
    else await this.tasks.update(input.id, { workspaceSelection: input.selection });
    return input.selection;
  }

  async createManagedWorktree(input: CreateManagedWorktreeInput): Promise<WorkspaceSelectionMember> {
    const { root, repositories } = await this.projectRepositories(input.projectId);
    const repositoryPath = await realpath(input.repositoryPath);
    if (!repositories.includes(repositoryPath)) throw new BadRequestException('O repositório não pertence ao projeto.');
    await this.assertBranch(repositoryPath, input.baseBranch);
    const baseSha = (await this.runGit(repositoryPath, ['rev-parse', `${input.baseBranch}^{commit}`])).trim();
    const prefix = input.ownerKind === 'conversation' ? 'chat' : 'task';
    const repositoryKey = createHash('sha256').update(repositoryPath).digest('hex').slice(0, 8);
    const suffix = repositories.length > 1 ? `-${repositoryKey}` : '';
    // A blank/unusable custom name falls back to the auto-generated managed branch.
    const customBranch = sanitizeGitBranchName(input.branchName ?? '');
    const branch = customBranch || `lilka/${prefix}-${input.ownerId}${suffix}`;
    const managedRoot = managedWorktreeRoot();
    // The managed worktree path stays under the managed root (so cleanup keeps
    // treating it as Lilka-owned) and is unique per owner+repo. When a custom
    // branch name is used, its slug is folded into the path so several named
    // worktrees for the same owner do not collide on disk.
    const pathSlug = customBranch ? `-${createHash('sha256').update(customBranch).digest('hex').slice(0, 8)}` : '';
    const worktreePath = join(managedRoot, `${prefix}-${input.ownerId}${suffix}${pathSlug}`);
    await mkdir(managedRoot, { recursive: true });
    const listed = await this.listRepositoryWorktrees(repositoryPath);
    const existingAtPath = listed.find((entry) => entry.worktreePath === canonicalPath(worktreePath));
    const existingForBranch = listed.find((entry) => entry.branch === branch);
    if (existingForBranch && existingForBranch.worktreePath !== worktreePath) {
      throw new BadRequestException(`A branch "${branch}" já está aberta em outro worktree: ${existingForBranch.worktreePath}`);
    }
    if (existingAtPath && existingAtPath.branch !== branch) {
      throw new BadRequestException(`O caminho gerenciado já pertence à branch ${existingAtPath.branch || 'detached'}.`);
    }
    const existing = existingAtPath;
    if (!existing) {
      // For a user-chosen branch name, reject up-front if the branch already
      // exists as a local ref (outside any worktree). `git worktree add -b`
      // would otherwise fail with a raw English message.
      if (customBranch) {
        const branchRef = await ExecHelper.execFile('git', ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], {
          cwd: repositoryPath,
          timeout: GIT_TIMEOUT_MS,
        });
        if (branchRef.exitCode === 0) {
          throw new BadRequestException(`Já existe uma branch chamada "${branch}" neste repositório. Escolha outro nome.`);
        }
      }
      const result = await ExecHelper.execFile('git', ['worktree', 'add', '-b', branch, worktreePath, input.baseBranch], {
        cwd: repositoryPath,
        timeout: 30_000,
      });
      if (result.exitCode !== 0) {
        const detail = (result.stderr || result.stdout || '').trim();
        throw new BadRequestException(detail ? `Não foi possível criar o worktree: ${detail}` : 'Não foi possível criar o worktree.');
      }
    }
    const canonicalWorktreePath = canonicalPath(worktreePath);
    const descriptor = existing ?? (await this.listRepositoryWorktrees(repositoryPath)).find((entry) => entry.worktreePath === canonicalWorktreePath);
    if (!descriptor) throw new Error('O worktree foi criado, mas não pôde ser descoberto.');
    return {
      ...descriptor,
      repositoryRelativePath: normalizeRelative(relative(root, repositoryPath)),
      baseBranch: input.baseBranch,
      baseSha,
      createdAt: new Date().toISOString(),
    };
  }

  /**
   * Provisions an ephemeral detached-HEAD worktree under `eval-sandboxes/` for
   * sandbox eval trials. Creates no durable branch and updates no project,
   * conversation, or task workspace assignments.
   */
  async createEphemeralEvalWorktree(input: {
    repositoryPath: string;
    runId: string;
    trialId: string;
    baseRef?: string;
  }): Promise<{ worktreePath: string; repositoryPath: string; baseSha: string }> {
    const repositoryPath = await realpath(input.repositoryPath);
    const ref = input.baseRef?.trim() || 'HEAD';
    const baseSha = (await this.runGit(repositoryPath, ['rev-parse', `${ref}^{commit}`])).trim();
    const sandboxesRoot = evalSandboxRoot();
    await mkdir(sandboxesRoot, { recursive: true });
    const safeKey = `eval-${input.runId.slice(0, 8)}-${input.trialId.slice(0, 8)}-${Date.now()}`;
    const worktreePath = join(sandboxesRoot, safeKey);
    const result = await ExecHelper.execFile('git', ['worktree', 'add', '--detach', worktreePath, baseSha], {
      cwd: repositoryPath,
      timeout: 30_000,
    });
    if (result.exitCode !== 0) {
      const detail = (result.stderr || result.stdout || '').trim();
      throw new BadRequestException(detail ? `Failed to create eval sandbox worktree: ${detail}` : 'Failed to create eval sandbox worktree.');
    }
    return { worktreePath: canonicalPath(worktreePath), repositoryPath, baseSha };
  }

  async removeEphemeralEvalWorktree(worktreePath: string, repositoryPath?: string): Promise<void> {
    const sandboxesRoot = evalSandboxRoot();
    const target = canonicalPath(worktreePath);
    if (!isInside(sandboxesRoot, target)) {
      throw new BadRequestException(`Refusing to remove eval sandbox outside managed root: ${target}`);
    }
    if (repositoryPath) {
      await ExecHelper.execFile('git', ['worktree', 'remove', '--force', target], {
        cwd: repositoryPath,
        timeout: 15_000,
      }).catch(() => undefined);
      await ExecHelper.execFile('git', ['worktree', 'prune'], {
        cwd: repositoryPath,
        timeout: 10_000,
      }).catch(() => undefined);
    }
    await rm(target, { recursive: true, force: true }).catch(() => undefined);
  }

  async reapOrphanEvalWorktrees(repositoryPaths: readonly string[] = []): Promise<number> {
    const sandboxesRoot = evalSandboxRoot();
    const { readdir } = await import('node:fs/promises');
    const entries = await readdir(sandboxesRoot, { withFileTypes: true }).catch(() => []);
    let removed = 0;
    for (const entry of entries) {
      if (!entry.name.startsWith('eval-')) continue;
      const target = join(sandboxesRoot, entry.name);
      await rm(target, { recursive: true, force: true }).catch(() => undefined);
      removed += 1;
    }
    for (const repoPath of repositoryPaths) {
      await ExecHelper.execFile('git', ['worktree', 'prune'], {
        cwd: repoPath,
        timeout: 10_000,
      }).catch(() => undefined);
    }
    return removed;
  }

  /**
   * Creates a project-scoped managed worktree from a base branch, independent of
   * any conversation/task owner. Used by the Cowork workspace switcher so users
   * can spin up a new worktree (Zed-style) and select it for the project.
   */
  async createProjectWorktree(input: CreateProjectWorktreeInput): Promise<WorkspaceSelectionMember> {
    const { root, repositories } = await this.projectRepositories(input.projectId);
    const repositoryPath = await realpath(input.repositoryPath);
    if (!repositories.includes(repositoryPath)) throw new BadRequestException('O repositório não pertence ao projeto.');
    await this.assertBranch(repositoryPath, input.baseBranch);
    const baseSha = (await this.runGit(repositoryPath, ['rev-parse', `${input.baseBranch}^{commit}`])).trim();

    const branch = normalizeWorktreeBranchName(input.branchName ?? input.baseBranch);
    if (!branch) throw new BadRequestException('Nome de branch inválido para o novo worktree.');

    const repositoryKey = createHash('sha256').update(repositoryPath).digest('hex').slice(0, 8);
    const branchKey = createHash('sha256').update(branch).digest('hex').slice(0, 8);
    const managedRoot = managedWorktreeRoot();
    const folderName = `project-${repositoryKey}-${branchKey}`;
    const worktreePath = join(managedRoot, folderName);
    await mkdir(managedRoot, { recursive: true });

    const listed = await this.listRepositoryWorktrees(repositoryPath);
    const existingForBranch = listed.find((entry) => entry.branch === branch);
    if (existingForBranch) {
      throw new BadRequestException(`A branch já está aberta em outro worktree: ${existingForBranch.worktreePath}`);
    }
    const existingAtPath = listed.find((entry) => entry.worktreePath === canonicalPath(worktreePath));
    if (existingAtPath && existingAtPath.branch !== branch) {
      throw new BadRequestException(`O caminho gerenciado já pertence à branch ${existingAtPath.branch || 'detached'}.`);
    }

    if (!existingAtPath) {
      const branchExists =
        (await ExecHelper.execFile('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { cwd: repositoryPath, timeout: GIT_TIMEOUT_MS }))
          .exitCode === 0;
      // Reuse an existing branch (checkout into a new worktree) or create a fresh one from the base branch.
      const addArgs = branchExists ? ['worktree', 'add', worktreePath, branch] : ['worktree', 'add', '-b', branch, worktreePath, input.baseBranch];
      const result = await ExecHelper.execFile('git', addArgs, {
        cwd: repositoryPath,
        timeout: 30_000,
      });
      if (result.exitCode !== 0) throw new BadRequestException(result.stderr || result.stdout || 'Não foi possível criar o worktree.');
    }

    const canonicalWorktreePath = canonicalPath(worktreePath);
    const descriptor = existingAtPath ?? (await this.listRepositoryWorktrees(repositoryPath)).find((entry) => entry.worktreePath === canonicalWorktreePath);
    if (!descriptor) throw new Error('O worktree foi criado, mas não pôde ser descoberto.');
    return {
      ...descriptor,
      repositoryRelativePath: normalizeRelative(relative(root, repositoryPath)),
      baseBranch: input.baseBranch,
      baseSha,
      createdAt: new Date().toISOString(),
    };
  }

  async createManagedSelection(input: {
    projectId: string;
    ownerKind: 'conversation' | 'task';
    ownerId: string;
    baseBranches: Record<string, string>;
    branchNames?: Record<string, string>;
    fallback?: WorkspaceSelection | null;
  }): Promise<WorkspaceSelection> {
    const listed = await this.listProjectWorktrees(input.projectId);
    const members: WorkspaceSelectionMember[] = [];
    try {
      for (const repository of listed.repositories) {
        const baseBranch = input.baseBranches[repository.repositoryPath];
        if (baseBranch) {
          members.push(
            await this.createManagedWorktree({
              projectId: input.projectId as UUID,
              ownerKind: input.ownerKind,
              ownerId: input.ownerId,
              repositoryPath: repository.repositoryPath,
              baseBranch,
              branchName: input.branchNames?.[repository.repositoryPath],
            }),
          );
          continue;
        }
        const fallback = input.fallback?.members.find((member) => member.repositoryPath === repository.repositoryPath);
        const selected = fallback ?? repository.worktrees.find((worktree) => worktree.isMain) ?? repository.worktrees[0];
        if (!selected) throw new BadRequestException(`Nenhum checkout disponível para ${repository.repositoryPath}.`);
        members.push(selected);
      }
      const selection = { version: 1 as const, members };
      await this.validateSelection(input.projectId, selection);
      return selection;
    } catch (error) {
      await this.removeManagedSelection({ version: 1, members });
      throw error;
    }
  }

  async removeManagedSelection(selection: WorkspaceSelection): Promise<void> {
    for (const member of selection.members.filter((candidate) => candidate.managed)) {
      const expectedRoot = managedWorktreeRoot();
      const path = await realpath(member.worktreePath).catch(() => resolve(member.worktreePath));
      if (!isInside(expectedRoot, path)) continue;
      await ExecHelper.execFile('git', ['worktree', 'remove', path], { cwd: member.repositoryPath, timeout: 30_000 }).catch(() => null);
    }
  }

  async cleanupOwnedSelection(ownerKind: 'conversation' | 'task', ownerId: string, selection: WorkspaceSelection | null | undefined) {
    const results: ManagedWorktreeCleanupResult[] = [];
    for (const member of selection?.members.filter((candidate) => candidate.managed) ?? []) {
      results.push(await this.cleanupManagedMember(member));
    }
    await rm(join(workspaceBundleRoot(), `${ownerKind}-${ownerId}`), { recursive: true, force: true }).catch(() => undefined);
    return results;
  }

  async cleanupOrphan(projectId: string, repositoryPath: string, worktreePath: string): Promise<ManagedWorktreeCleanupResult> {
    const listed = await this.listProjectWorktrees(projectId);
    const repository = listed.repositories.find((candidate) => candidate.repositoryPath === canonicalPath(repositoryPath));
    const member = repository?.worktrees.find((candidate) => candidate.worktreePath === canonicalPath(worktreePath));
    if (!member || !member.managed || member.assignedTo.length) throw new BadRequestException('A worktree não é uma órfã gerenciada deste projeto.');
    return this.cleanupManagedMember(member);
  }

  /**
   * Removes a non-primary worktree of a project repository and, by default, the
   * local branch it had checked out. Refuses dirty or locked worktrees and any
   * worktree still assigned to a conversation/task. If the project selection
   * pointed at the removed worktree, it falls back to the primary checkout.
   */
  async deleteProjectWorktree(input: {
    projectId: string;
    repositoryPath: string;
    worktreePath: string;
    deleteBranch?: boolean;
  }): Promise<{ repositoryPath: string; worktreePath: string; branch: string; branchDeleted: boolean }> {
    const listed = await this.listProjectWorktrees(input.projectId);
    const repository = listed.repositories.find((candidate) => candidate.repositoryPath === canonicalPath(input.repositoryPath));
    if (!repository) throw new BadRequestException('O repositório não pertence ao projeto.');
    const member = repository.worktrees.find((candidate) => candidate.worktreePath === canonicalPath(input.worktreePath));
    if (!member) throw new BadRequestException('O worktree não pertence a este repositório.');
    if (member.isMain) throw new BadRequestException('O checkout principal não pode ser removido.');
    if (member.assignedTo.length) {
      throw new BadRequestException(`O worktree ainda está em uso por ${member.assignedTo.map((owner) => owner.label).join(', ')}.`);
    }

    const path = await realpath(member.worktreePath).catch(() => resolve(member.worktreePath));
    const state = await this.worktreeState(path);
    if (state.conflicted) throw new BadRequestException('O worktree tem conflitos pendentes. Resolva-os antes de remover.');
    if (state.dirty) throw new BadRequestException('O worktree tem alterações não commitadas. Faça commit ou descarte-as antes de remover.');
    if (state.unpushed > 0) {
      throw new BadRequestException(`O worktree tem ${state.unpushed} commit(s) que ainda não existem em nenhum remoto. Faça push antes de remover.`);
    }
    const worktrees = await this.runGit(member.repositoryPath, ['worktree', 'list', '--porcelain']);
    const block = worktrees.split(/\n\n+/).find((entry) => entry.startsWith(`worktree ${path}\n`) || entry.trim() === `worktree ${path}`);
    if (block && /^locked(?:\s|$)/m.test(block)) throw new BadRequestException('O worktree está travado (locked).');

    const removed = await ExecHelper.execFile('git', ['worktree', 'remove', path], { cwd: member.repositoryPath, timeout: 30_000 });
    if (removed.exitCode !== 0) throw new BadRequestException(removed.stderr || removed.stdout || 'Não foi possível remover o worktree.');

    let branchDeleted = false;
    const branch = member.detached ? '' : member.branch;
    if ((input.deleteBranch ?? true) && branch) {
      const deleted = await ExecHelper.execFile('git', ['branch', '-D', branch], { cwd: member.repositoryPath, timeout: GIT_TIMEOUT_MS });
      branchDeleted = deleted.exitCode === 0;
    }

    const project = await this.projects.findOneBy({ id: input.projectId });
    const selection = project?.workspaceSelection;
    if (selection?.members.some((candidate) => canonicalPath(candidate.worktreePath) === member.worktreePath)) {
      const main = repository.worktrees.find((candidate) => candidate.isMain);
      if (main) {
        const { isMain: _isMain, assignedTo: _assignedTo, ...fallback } = main;
        await this.setProjectSelection(input.projectId, {
          version: 1,
          members: selection.members.map((candidate) => (canonicalPath(candidate.worktreePath) === member.worktreePath ? fallback : candidate)),
        });
      }
    }

    return { repositoryPath: member.repositoryPath, worktreePath: member.worktreePath, branch, branchDeleted };
  }

  async queryChanges(
    projectId: string,
    selection?: WorkspaceSelection,
    repositoryPath?: string,
    comparison?: { baseBranch: string; headBranch: string; mode?: 'direct' | 'merge-base'; includeWorkingTree?: boolean },
  ): Promise<{ changes: FileChangeEntry[] }> {
    if (repositoryPath) {
      const targetRepoPath = canonicalPath(repositoryPath);
      let member = selection?.members.find((candidate) => canonicalPath(candidate.repositoryPath) === targetRepoPath);
      if (!member && !selection) {
        const stored = await this.projectStoredSelection(projectId);
        const fallback = stored ?? (await this.defaultSelection(projectId));
        member = fallback.members.find((candidate) => canonicalPath(candidate.repositoryPath) === targetRepoPath);
      }
      if (!member) throw new BadRequestException('O repositório selecionado não pertence ao workspace.');
      await this.validateSelectionMember(projectId, member);
      const changes = comparison ? await this.branchChanges(member, comparison) : await this.memberChanges(member);
      return { changes };
    }
    const effectiveSelection = selection ?? (await this.projectStoredSelection(projectId)) ?? (await this.defaultSelection(projectId));
    await this.validateSelection(projectId, effectiveSelection);
    const changes = (
      await Promise.all(effectiveSelection.members.map((member) => (comparison ? this.branchChanges(member, comparison) : this.memberChanges(member))))
    ).flat();
    return { changes };
  }

  async resolveExecutionPath(ownerKind: 'conversation' | 'task', ownerId: string, selection: WorkspaceSelection): Promise<string> {
    if (selection.members.length === 1) return realpath(selection.members[0].worktreePath);
    const bundle = join(workspaceBundleRoot(), `${ownerKind}-${ownerId}`);
    await mkdir(bundle, { recursive: true });
    const memberRoots: string[] = [];
    for (const member of selection.members) {
      const target = join(bundle, member.repositoryRelativePath === '.' ? basename(member.repositoryPath) : member.repositoryRelativePath);
      const source = await realpath(member.worktreePath);
      memberRoots.push(source);
      try {
        const existing = await lstat(target);
        if (existing.isSymbolicLink()) {
          const linkedSource = await realpath(target).catch((error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') return null;
            throw error;
          });
          if (linkedSource === source) continue;
          await unlink(target);
          await symlink(source, target, 'dir');
          continue;
        }
        throw new BadRequestException(`O bundle de workspace já contém um caminho incompatível: ${target}`);
      } catch (error) {
        if (error instanceof BadRequestException) throw error;
        await mkdir(resolve(target, '..'), { recursive: true });
        await symlink(source, target, 'dir');
      }
    }
    await writeWorkspaceBundleManifest(bundle, memberRoots);
    return bundle;
  }

  async resolveProjectExecutionPath(projectId: string, ownerKind: 'conversation' | 'task', ownerId: string, selection: WorkspaceSelection): Promise<string> {
    await this.validateSelection(projectId, selection);
    if (!selection.members.length) return (await this.projectRepositories(projectId, true)).root;
    return this.resolveExecutionPath(ownerKind, ownerId, selection);
  }

  /** Interactive terminals always open in a real checkout — never in task/conversation bundles. */
  async resolveInteractiveTerminalPath(
    projectId: string,
    options: { worktreePath?: string; repositoryPath?: string; selection?: WorkspaceSelection },
  ): Promise<string> {
    const { root, repositories } = await this.projectRepositories(projectId, true);
    const projectRoot = await realpath(root);
    if (!repositories.length) {
      if (options.repositoryPath?.trim() || options.selection?.members.length) {
        throw new BadRequestException('This project has no Git checkout to select.');
      }
      if (options.worktreePath?.trim() && canonicalPath(await realpath(options.worktreePath.trim())) !== canonicalPath(projectRoot)) {
        throw new BadRequestException('The terminal must use the configured project folder.');
      }
      return projectRoot;
    }
    const canonicalProjectRoot = canonicalPath(projectRoot);
    const repositoryRoots = await Promise.all(repositories.map((repositoryPath) => realpath(repositoryPath)));
    const usesNestedRepositories = repositories.length > 1 || repositoryRoots.some((repositoryRoot) => canonicalPath(repositoryRoot) !== canonicalProjectRoot);

    // Composite workspaces keep the shell at the configured project folder, not inside a child repo.
    if (usesNestedRepositories) {
      return projectRoot;
    }

    if (options.worktreePath?.trim()) {
      const resolved = await this.resolveRegisteredProjectCheckout(projectId, options.worktreePath.trim());
      if (options.repositoryPath?.trim()) {
        const repositoryPath = canonicalPath(options.repositoryPath.trim());
        const available = await this.listRepositoryWorktrees(repositoryPath);
        if (!available.some((entry) => canonicalPath(entry.worktreePath) === canonicalPath(resolved))) {
          throw new BadRequestException('O checkout do terminal não pertence ao repositório selecionado.');
        }
      }
      return resolved;
    }

    const listed = await this.listProjectWorktrees(projectId);
    const selection = options.selection ?? listed.selection ?? (await this.defaultSelection(projectId));
    await this.validateSelection(projectId, selection);

    if (options.repositoryPath?.trim()) {
      const repositoryPath = canonicalPath(options.repositoryPath.trim());
      const member = selection.members.find((candidate) => canonicalPath(candidate.repositoryPath) === repositoryPath);
      if (!member) throw new BadRequestException('O repositório selecionado não pertence ao workspace.');
      return realpath(member.worktreePath);
    }

    if (selection.members.length === 1) {
      return realpath(selection.members[0].worktreePath);
    }

    throw new BadRequestException('Informe o checkout do terminal para projetos com múltiplos repositórios.');
  }

  /** Validate a checkout path against live git worktree state, not persisted workspace selection. */
  async resolveRegisteredProjectCheckout(projectId: string, worktreePath: string): Promise<string> {
    const requested = await realpath(worktreePath);
    const { root, repositories } = await this.projectRepositories(projectId);
    if (!isInside(root, requested)) {
      throw new BadRequestException('O checkout do terminal está fora da pasta do projeto.');
    }

    for (const repositoryPath of repositories) {
      const available = await this.listRepositoryWorktrees(repositoryPath);
      if (available.some((entry) => canonicalPath(entry.worktreePath) === canonicalPath(requested))) {
        return requested;
      }
    }

    throw new BadRequestException('O checkout do terminal não é um worktree Git registrado neste projeto.');
  }

  private async branchChanges(
    member: WorkspaceSelectionMember,
    comparison: { baseBranch: string; headBranch: string; mode?: 'direct' | 'merge-base'; includeWorkingTree?: boolean },
  ): Promise<FileChangeEntry[]> {
    const cwd = await realpath(member.worktreePath);
    // Resolve each ref independently before constructing a revision range. This also
    // prevents user-supplied refs from being interpreted as Git options or ranges.
    const resolveRef = async (ref: string) => {
      if (!ref || ref.startsWith('-') || ref.includes('..')) throw new BadRequestException('Branch inválida.');
      return (await this.runGit(cwd, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`])).trim();
    };
    const [base, head] = await Promise.all([resolveRef(comparison.baseBranch), resolveRef(comparison.headBranch)]);
    const mode = comparison.mode ?? (comparison.includeWorkingTree ? 'merge-base' : 'direct');
    const leftRef = mode === 'merge-base' ? (await this.runGit(cwd, ['merge-base', base, head]).catch(() => '')).trim() || base : base;

    let useWorkingTree = false;
    if (comparison.includeWorkingTree) {
      if (comparison.headBranch === 'HEAD') {
        useWorkingTree = true;
      } else {
        const currentBranch = (await this.runGit(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD']).catch(() => '')).trim();
        if (currentBranch) {
          useWorkingTree = currentBranch === comparison.headBranch;
        } else {
          const currentHead = (await this.runGit(cwd, ['rev-parse', '--verify', '--end-of-options', 'HEAD^{commit}']).catch(() => '')).trim();
          useWorkingTree = Boolean(currentHead) && head === currentHead;
        }
      }
    }

    const statusArgs = useWorkingTree ? ['diff', '--name-status', '-z', leftRef, '--'] : ['diff', '--name-status', '-z', leftRef, head, '--'];
    const status = await this.runGit(cwd, statusArgs);
    const groups = this.parseGitNameStatusZ(status);
    const diffs = await mapGitDiffs(groups, (group) =>
      this.runGit(
        cwd,
        useWorkingTree
          ? ['diff', '--no-ext-diff', '--unified=3', leftRef, '--', ...group.paths]
          : ['diff', '--no-ext-diff', '--unified=3', leftRef, head, '--', ...group.paths],
        { maxBuffer: GIT_FILE_DIFF_MAX_BUFFER },
      ),
    );
    const parsed = diffs.flatMap((diff) => this.diffParser.parse(diff).map((entry) => this.decorate(entry, member)));
    if (useWorkingTree) {
      const untracked = await this.collectUntrackedEntries(cwd, member);
      if (untracked.length > 0) {
        parsed.push(...untracked);
        return this.consolidateByFile(parsed);
      }
    }
    return parsed;
  }

  private async collectUntrackedEntries(cwd: string, member: WorkspaceSelectionMember): Promise<FileChangeEntry[]> {
    const untrackedRaw = await this.runGit(cwd, ['ls-files', '--others', '--exclude-standard', '-z']);
    const untracked = untrackedRaw.split('\0').filter(Boolean);
    const entries: FileChangeEntry[] = [];
    for (const path of untracked) {
      const absolute = resolve(cwd, path);
      if (!isInside(cwd, absolute)) continue;
      let hunks: FileChangeEntry['hunks'] = [];
      try {
        const content = await readFile(absolute, 'utf8');
        if (!content.includes('\0')) {
          const allLines = content.split('\n');
          const truncated = allLines.length > UNTRACKED_PREVIEW_MAX_LINES;
          const visibleLines = truncated ? allLines.slice(0, UNTRACKED_PREVIEW_MAX_LINES) : allLines;
          const diffLines = visibleLines.map((line, lineIndex) => ({ type: '+' as const, content: line, newLineNumber: lineIndex + 1 }));
          if (truncated) {
            diffLines.push({
              type: '+',
              content: `… (${allLines.length - UNTRACKED_PREVIEW_MAX_LINES} linhas omitidas)`,
              newLineNumber: UNTRACKED_PREVIEW_MAX_LINES + 1,
            });
          }
          hunks = [
            {
              oldStart: 0,
              oldCount: 0,
              newStart: 1,
              newCount: visibleLines.length + (truncated ? 1 : 0),
              lines: diffLines,
            },
          ];
        }
      } catch {
        /* binary or unreadable: keep file-level change */
      }
      entries.push(this.decorate({ path, status: 'added', changeArea: 'untracked', hunks }, member));
    }
    return entries;
  }

  private async memberChanges(member: WorkspaceSelectionMember): Promise<FileChangeEntry[]> {
    const cwd = await realpath(member.worktreePath);
    const diffBuffer = { maxBuffer: GIT_FILE_DIFF_MAX_BUFFER };
    const [stagedStatusRaw, unstagedStatusRaw] = await Promise.all([
      this.runGit(cwd, ['diff', '--cached', '--name-status', '-z', '--']),
      this.runGit(cwd, ['diff', '--name-status', '-z', '--']),
    ]);
    const stagedGroups = this.parseGitNameStatusZ(stagedStatusRaw);
    const unstagedGroups = this.parseGitNameStatusZ(unstagedStatusRaw);

    const [stagedDiffs, unstagedDiffs] = await Promise.all([
      mapGitDiffs(stagedGroups, (group) =>
        this.runGit(cwd, ['diff', '--cached', '--no-ext-diff', '--unified=3', '--', ...group.paths], diffBuffer).catch(() => ''),
      ),
      mapGitDiffs(unstagedGroups, (group) => this.runGit(cwd, ['diff', '--no-ext-diff', '--unified=3', '--', ...group.paths], diffBuffer).catch(() => '')),
    ]);

    const parsed: FileChangeEntry[] = [];
    for (let index = 0; index < stagedGroups.length; index += 1) {
      const diff = stagedDiffs[index];
      if (!diff.trim()) continue;
      parsed.push(...this.diffParser.parse(diff).map((entry) => this.decorate({ ...entry, changeArea: 'staged' }, member)));
    }
    for (let index = 0; index < unstagedGroups.length; index += 1) {
      const diff = unstagedDiffs[index];
      if (!diff.trim()) continue;
      parsed.push(...this.diffParser.parse(diff).map((entry) => this.decorate({ ...entry, changeArea: 'unstaged' }, member)));
    }

    const untracked = await this.collectUntrackedEntries(cwd, member);
    parsed.push(...untracked);
    return this.consolidateByFile(parsed);
  }

  /** Porcelain `-z` records from `git diff --name-status`: one or two paths per change (renames/copies). */
  private parseGitNameStatusZ(raw: string): Array<{ paths: string[] }> {
    const tokens = raw.split('\0').filter((token) => token.length > 0);
    const groups: Array<{ paths: string[] }> = [];
    let index = 0;
    while (index < tokens.length) {
      const status = tokens[index];
      index += 1;
      if (!status) break;
      const firstPath = tokens[index];
      if (!firstPath) break;
      index += 1;
      if (status.startsWith('R') || status.startsWith('C')) {
        const secondPath = tokens[index];
        if (!secondPath) break;
        index += 1;
        groups.push({ paths: [firstPath, secondPath] });
      } else {
        groups.push({ paths: [firstPath] });
      }
    }
    return groups;
  }

  /**
   * Collapse the staged/unstaged/untracked entries of a single file into one
   * consolidated entry, mirroring how a PR shows one card per file. Git emits a
   * file that has both staged and unstaged edits in two separate diffs; keeping
   * them apart rendered the same file as duplicate cards in the changes panel.
   */
  private consolidateByFile(entries: FileChangeEntry[]): FileChangeEntry[] {
    const merged = new Map<string, FileChangeEntry>();
    const ordered: FileChangeEntry[] = [];
    for (const entry of entries) {
      const key = `${entry.repositoryId ?? ''}\0${entry.path}`;
      const existing = merged.get(key);
      if (!existing) {
        const created: FileChangeEntry = { ...entry, hunks: [...entry.hunks] };
        merged.set(key, created);
        ordered.push(created);
        continue;
      }
      existing.hunks.push(...entry.hunks);
      existing.changeArea = existing.changeArea === entry.changeArea ? existing.changeArea : 'mixed';
      existing.status = this.mergeStatus(existing.status, entry.status);
      if (!existing.oldPath && entry.oldPath) existing.oldPath = entry.oldPath;
    }
    for (const entry of ordered) {
      entry.hunks = this.orderHunks(entry.hunks);
    }
    return ordered;
  }

  /** Effective working-tree status when a file appears in multiple diff areas. */
  private mergeStatus(a: FileChangeStatus, b: FileChangeStatus): FileChangeStatus {
    if (a === b) return a;
    const priority: FileChangeStatus[] = ['deleted', 'renamed', 'added', 'modified'];
    return priority.find((status) => status === a || status === b) ?? a;
  }

  /** Sort hunks by position and drop exact duplicates produced by overlapping diff areas. */
  private orderHunks(hunks: FileChangeEntry['hunks']): FileChangeEntry['hunks'] {
    const sorted = [...hunks].sort((a, b) => a.newStart - b.newStart || a.oldStart - b.oldStart);
    const seen = new Set<string>();
    const unique: FileChangeEntry['hunks'] = [];
    for (const hunk of sorted) {
      const fingerprint = `${hunk.oldStart},${hunk.oldCount},${hunk.newStart},${hunk.newCount}:${hunk.lines.map((line) => `${line.type}${line.content}`).join('\n')}`;
      if (seen.has(fingerprint)) continue;
      seen.add(fingerprint);
      unique.push(hunk);
    }
    return unique;
  }

  private async cleanupManagedMember(member: WorkspaceSelectionMember): Promise<ManagedWorktreeCleanupResult> {
    const base = { repositoryPath: member.repositoryPath, worktreePath: member.worktreePath, branch: member.branch };
    const expectedRoot = managedWorktreeRoot();
    const path = await realpath(member.worktreePath).catch(() => resolve(member.worktreePath));
    if (!isInside(expectedRoot, path)) return { ...base, outcome: 'preserved', reason: 'outside-managed-root' };
    if (!member.baseSha) return { ...base, outcome: 'preserved', reason: 'legacy' };
    try {
      const porcelain = await this.runGit(path, ['status', '--porcelain=v2', '--untracked-files=all']);
      if (/^u /m.test(porcelain)) return { ...base, outcome: 'preserved', reason: 'conflicted' };
      if (porcelain.trim()) return { ...base, outcome: 'preserved', reason: 'dirty' };
      const worktrees = await this.runGit(member.repositoryPath, ['worktree', 'list', '--porcelain']);
      const block = worktrees.split(/\n\n+/).find((entry) => entry.startsWith(`worktree ${path}\n`) || entry.trim() === `worktree ${path}`);
      if (block && /^locked(?:\s|$)/m.test(block)) return { ...base, outcome: 'preserved', reason: 'locked' };
      const head = (await this.runGit(path, ['rev-parse', 'HEAD'])).trim();
      if (head !== member.baseSha) {
        const upstream = await ExecHelper.execFile('git', ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'], {
          cwd: path,
          timeout: GIT_TIMEOUT_MS,
        });
        if (upstream.exitCode !== 0) return { ...base, outcome: 'preserved', reason: 'unpublished' };
        const ahead = Number((await this.runGit(path, ['rev-list', '--count', '@{upstream}..HEAD'])).trim());
        if (ahead > 0) return { ...base, outcome: 'preserved', reason: 'unpublished' };
      }
      const removed = await ExecHelper.execFile('git', ['worktree', 'remove', path], { cwd: member.repositoryPath, timeout: 30_000 });
      if (removed.exitCode !== 0) return { ...base, outcome: 'preserved', reason: 'unavailable' };
      return { ...base, outcome: 'removed' };
    } catch {
      return { ...base, outcome: 'preserved', reason: 'unavailable' };
    }
  }

  private decorate(entry: FileChangeEntry, member: WorkspaceSelectionMember): FileChangeEntry {
    const prefix = member.repositoryRelativePath === '.' ? '' : `${member.repositoryRelativePath}/`;
    return {
      ...entry,
      repositoryId: member.repositoryPath,
      repositoryRelativePath: member.repositoryRelativePath,
      workspaceRelativePath: `${prefix}${entry.path}`,
    };
  }

  private async projectStoredSelection(projectId: string): Promise<WorkspaceSelection | null> {
    const project = await this.projects.findOneBy({ id: projectId });
    return (project?.workspaceSelection as WorkspaceSelection | null | undefined) ?? null;
  }

  private async validateSelectionMember(projectId: string, member: WorkspaceSelectionMember): Promise<void> {
    const { repositories } = await this.projectRepositories(projectId, true);
    const expected = new Set(repositories);
    const repositoryPath = await realpath(member.repositoryPath);
    const worktreePath = await realpath(member.worktreePath);
    if (!expected.has(repositoryPath)) throw new BadRequestException('A seleção contém um repositório fora do projeto.');
    const available = await this.listRepositoryWorktrees(repositoryPath);
    if (!available.some((entry) => entry.worktreePath === worktreePath)) {
      throw new BadRequestException('A seleção contém um diretório que não é um worktree registrado.');
    }
  }

  private async validateSelection(projectId: string, selection: WorkspaceSelection): Promise<void> {
    const { repositories } = await this.projectRepositories(projectId, true);
    const expected = new Set(repositories);
    if (selection.members.length !== expected.size) throw new BadRequestException('Selecione um checkout/worktree para cada repositório do projeto.');
    for (const member of selection.members) {
      const repositoryPath = await realpath(member.repositoryPath);
      const worktreePath = await realpath(member.worktreePath);
      if (!expected.has(repositoryPath)) throw new BadRequestException('A seleção contém um repositório fora do projeto.');
      const available = await this.listRepositoryWorktrees(repositoryPath);
      if (!available.some((entry) => entry.worktreePath === worktreePath))
        throw new BadRequestException('A seleção contém um diretório que não é um worktree registrado.');
    }
  }

  private async projectRepositories(projectId: string, allowWithoutGit = false) {
    const project = await this.projects.findOneBy({ id: projectId });
    if (!project?.localFolderPath) throw new NotFoundException('Projeto sem pasta local configurada.');
    const root = await realpath(project.localFolderPath);
    if (isHomeProjectPath(project.localFolderPath)) {
      if (allowWithoutGit) return { project, root, repositories: [] as string[] };
      throw new BadRequestException('O projeto Default não possui repositórios Git próprios.');
    }
    const inspection = await inspectGitWorkspace(root);
    if (!allowWithoutGit && !inspection.repositories.length) throw new BadRequestException('O projeto não possui repositórios Git.');
    return { project, root: inspection.root, repositories: inspection.repositories };
  }

  /**
   * Summarises whether a checkout can be discarded without losing work: no
   * uncommitted changes and every commit on HEAD already exists on a remote
   * (or, for repositories without remotes, on another local branch).
   */
  private async worktreeState(worktreePath: string): Promise<{ dirty: boolean; conflicted: boolean; unpushed: number; clean: boolean }> {
    const porcelain = await this.runGit(worktreePath, ['status', '--porcelain=v2', '--untracked-files=all']);
    const conflicted = /^u /m.test(porcelain);
    const dirty = porcelain.trim().length > 0;
    const remotes = (await this.runGit(worktreePath, ['remote'])).trim();
    let unpushed = 0;
    if (remotes) {
      unpushed = Number.parseInt((await this.runGit(worktreePath, ['rev-list', '--count', 'HEAD', '--not', '--remotes'])).trim(), 10) || 0;
    } else {
      const head = (await this.runGit(worktreePath, ['rev-parse', '--symbolic-full-name', 'HEAD'])).trim();
      const others = (await this.runGit(worktreePath, ['for-each-ref', '--format=%(refname)', 'refs/heads']))
        .split('\n')
        .map((ref) => ref.trim())
        .filter((ref) => ref && ref !== head);
      unpushed = Number.parseInt((await this.runGit(worktreePath, ['rev-list', '--count', 'HEAD', '--not', ...others])).trim(), 10) || 0;
    }
    return { dirty, conflicted, unpushed, clean: !dirty && !conflicted && unpushed === 0 };
  }

  private async listRepositoryWorktrees(repositoryPath: string): Promise<Array<Omit<WorktreeDescriptor, 'repositoryRelativePath' | 'assignedTo'>>> {
    const result = await ExecHelper.execFile('git', ['worktree', 'list', '--porcelain'], { cwd: repositoryPath, timeout: GIT_TIMEOUT_MS });
    if (result.exitCode !== 0) throw new Error(result.stderr || 'Não foi possível listar os worktrees.');
    const canonicalRepositoryPath = await realpath(repositoryPath);
    const originConfig = await this.runGit(repositoryPath, ['config', '--local', '--get-regexp', '^branch\\..*\\.lilkaorigin$']);
    const origins = new Map<string, { baseBranch: string; baseSha?: string; createdAt?: string }>();
    for (const line of originConfig.split('\n')) {
      const separator = line.indexOf(' ');
      if (separator < 0) continue;
      try {
        const value = JSON.parse(line.slice(separator + 1));
        if (typeof value.baseBranch !== 'string') continue;
        origins.set(line.slice('branch.'.length, separator - '.lilkaorigin'.length), {
          baseBranch: value.baseBranch,
          ...(typeof value.baseSha === 'string' ? { baseSha: value.baseSha } : {}),
          ...(typeof value.createdAt === 'string' ? { createdAt: value.createdAt } : {}),
        });
      } catch {
        /* Ignore malformed optional origin metadata. */
      }
    }
    const listed = result.stdout
      .trim()
      .split(/\n\n+/)
      .filter(Boolean)
      .map((block, index) => {
        const fields = Object.fromEntries(
          block.split('\n').map((line) => {
            const index = line.indexOf(' ');
            return index < 0 ? [line, 'true'] : [line.slice(0, index), line.slice(index + 1)];
          }),
        );
        const worktreePath = canonicalPath(fields.worktree);
        const branchRef = fields.branch ?? '';
        return {
          repositoryPath: canonicalRepositoryPath,
          worktreePath,
          branch: branchRef.replace(/^refs\/heads\//, '') || fields.HEAD || '',
          ...origins.get(branchRef.replace(/^refs\/heads\//, '')),
          detached: fields.detached === 'true' || !branchRef,
          managed: isInside(managedWorktreeRoot(), worktreePath),
          // `git worktree list --porcelain` always emits the primary checkout first,
          // even when the command is executed from a linked worktree.
          isMain: index === 0,
        };
      });
    const accessible = await Promise.all(
      listed.map(async (worktree) => {
        try {
          await realpath(worktree.worktreePath);
          return worktree;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
          throw error;
        }
      }),
    );
    return accessible.filter((worktree): worktree is NonNullable<typeof worktree> => worktree !== null);
  }

  private async listRepositoryBranches(repositoryPath: string): Promise<string[]> {
    const result = await ExecHelper.execFile('git', ['for-each-ref', '--sort=refname', '--format=%(refname)', 'refs/heads', 'refs/remotes'], {
      cwd: repositoryPath,
      timeout: GIT_TIMEOUT_MS,
    });
    if (result.exitCode !== 0) throw new Error(result.stderr || 'Não foi possível listar as branches.');
    return parseGitRepositoryBranchListing(result.stdout);
  }

  private async assignments(projectId: string) {
    const [conversations, tasks] = await Promise.all([
      this.conversations.find({ where: { projectId: projectId as UUID }, select: { id: true, title: true, workspaceSelection: true } }),
      this.tasks.find({ where: { projectId }, select: { id: true, input: true, workspaceSelection: true } }),
    ]);
    return [
      ...conversations.flatMap(
        (owner) =>
          owner.workspaceSelection?.members.map((member) => ({
            kind: 'conversation' as const,
            id: owner.id,
            label: owner.title,
            worktreePath: member.worktreePath,
            baseBranch: member.baseBranch,
            baseSha: member.baseSha,
            createdAt: member.createdAt,
          })) ?? [],
      ),
      ...tasks.flatMap(
        (owner) =>
          owner.workspaceSelection?.members.map((member) => ({
            kind: 'task' as const,
            id: owner.id,
            label: owner.input || 'Task',
            worktreePath: member.worktreePath,
            baseBranch: member.baseBranch,
            baseSha: member.baseSha,
            createdAt: member.createdAt,
          })) ?? [],
      ),
    ];
  }

  private async assertBranch(repositoryPath: string, branch: string) {
    const result = await ExecHelper.execFile('git', ['rev-parse', '--verify', `${branch}^{commit}`], { cwd: repositoryPath, timeout: GIT_TIMEOUT_MS });
    if (result.exitCode !== 0) throw new BadRequestException(`Branch-base não encontrada: ${branch}`);
  }

  private async runGit(cwd: string, args: string[], options?: { maxBuffer?: number }): Promise<string> {
    const result = await ExecHelper.execFile('git', args, { cwd, timeout: GIT_TIMEOUT_MS, maxBuffer: options?.maxBuffer });
    if (result.exitCode !== 0 && result.exitCode !== 1) throw new Error(result.stderr || result.stdout || `Git exited with ${result.exitCode}`);
    return result.stdout;
  }
}

function normalizeRelative(value: string): string {
  return value && value !== '' ? value.replaceAll('\\', '/') : '.';
}
function isInside(root: string, candidate: string): boolean {
  const rel = relative(resolve(root), resolve(candidate));
  return rel === '' || (!rel.startsWith('..') && !rel.startsWith('/'));
}
function managedWorktreeRoot(): string {
  return canonicalPath(process.env.LILKA_WORKTREE_ROOT || join(resolveLilkaDataDirectory(), 'worktrees'));
}
function evalSandboxRoot(): string {
  return canonicalPath(process.env.LILKA_EVAL_SANDBOX_ROOT || join(resolveLilkaDataDirectory(), 'eval-sandboxes'));
}
function workspaceBundleRoot(): string {
  return canonicalPath(process.env.LILKA_WORKSPACE_BUNDLE_ROOT || join(resolveLilkaDataDirectory(), 'workspaces'));
}
function canonicalPath(path: string): string {
  try {
    return realpathSync(resolve(path));
  } catch {
    return resolve(path);
  }
}

/**
 * Sanitizes a user-provided worktree branch name into a valid git ref segment.
 * Keeps slashes for namespacing (e.g. `feature/x`), replaces illegal characters,
 * and collapses separators. Returns an empty string when nothing usable remains.
 */
function normalizeWorktreeBranchName(raw: string): string {
  return raw
    .trim()
    .replace(/[\s~^:?*[\]\\]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/\/{2,}/g, '/')
    .replace(/^[/.]+|[/.]+$/g, '')
    .replace(/-{2,}/g, '-');
}
