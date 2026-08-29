import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ChangeScopeEntity } from '@/server/lilka/change-scopes/domain/entities/change-scope.entity';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { TigCheckpointEntity } from '../entities/tig-checkpoint.entity';
import { TigCheckpointSource } from '../enums/tig.enum';

export interface CaptureTigCheckpointInput {
  cwd: string;
  rootId?: string | null;
  rootMemberId?: string | null;
  scopeId?: string | null;
  sessionId?: string | null;
  repositoryId: string;
  parentCheckpointId?: string | null;
  source: TigCheckpointSource;
  executionId?: string | null;
  attemptId?: string | null;
}

export interface CreateTigTreeCheckpointInput extends Omit<CaptureTigCheckpointInput, 'parentCheckpointId'> {
  treeSha: string;
  gitHeadSha: string;
  parentCheckpointId?: string | null;
  mergeParentCheckpointId?: string | null;
}

@Injectable()
export class TigCheckpointService {
  constructor(
    @InjectRepository(TigCheckpointEntity) private readonly checkpoints: Repository<TigCheckpointEntity>,
    @InjectRepository(ChangeScopeEntity) private readonly scopes: Repository<ChangeScopeEntity>,
  ) {}

  async capture(input: CaptureTigCheckpointInput): Promise<TigCheckpointEntity> {
    const gitHeadSha = await this.git(input.cwd, ['rev-parse', 'HEAD']);
    const temp = await mkdtemp(join(tmpdir(), 'lilka-tig-index-'));
    const indexPath = join(temp, 'index');
    const env = { ...process.env, GIT_INDEX_FILE: indexPath };
    try {
      await this.git(input.cwd, ['read-tree', gitHeadSha], env);
      await this.git(input.cwd, ['add', '-A', '--', '.'], env);
      await this.git(input.cwd, ['rm', '--cached', '--ignore-unmatch', '--', '.lilka-tig-git-token'], env);
      const treeSha = await this.git(input.cwd, ['write-tree'], env);
      return this.createFromTree({ ...input, gitHeadSha, treeSha });
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  }

  async createFromTree(input: CreateTigTreeCheckpointInput): Promise<TigCheckpointEntity> {
    const parent = input.parentCheckpointId ? await this.checkpoints.findOneBy({ id: input.parentCheckpointId }) : null;
    const mergeParent = input.mergeParentCheckpointId ? await this.checkpoints.findOneBy({ id: input.mergeParentCheckpointId }) : null;
    const parentSha = parent?.checkpointCommitSha ?? input.gitHeadSha;
    const args = ['commit-tree', input.treeSha, '-p', parentSha];
    if (mergeParent && mergeParent.checkpointCommitSha !== parentSha) args.push('-p', mergeParent.checkpointCommitSha);
    args.push('-m', `TIG checkpoint ${input.scopeId ?? input.rootId ?? 'root'}`);
    const checkpointCommitSha = await this.git(input.cwd, args, this.tigIdentityEnv());
    const privateRef = this.privateRef(input);
    const expected = parent?.privateRef === privateRef ? parent.checkpointCommitSha : await this.readRef(input.cwd, privateRef);
    await this.git(input.cwd, ['update-ref', privateRef, checkpointCommitSha, expected ?? '']);
    const diff = await this.git(input.cwd, ['diff-tree', '-r', '--binary', '--no-ext-diff', parentSha, checkpointCommitSha]);
    const checkpoint = await this.checkpoints.save(this.checkpoints.create({
      ...input,
      checkpointCommitSha,
      privateRef,
      diffHash: createHash('sha256').update(diff).digest('hex'),
    }));
    if (input.scopeId) {
      await this.scopes.update(input.scopeId, {
        tigRootId: input.rootId,
        tigSessionId: input.sessionId,
        currentCheckpointId: checkpoint.id,
        gitHeadSha: input.gitHeadSha,
      });
    }
    return checkpoint;
  }

  async createManifest(input: Omit<CaptureTigCheckpointInput, 'cwd'> & { manifestTreeHash: string }): Promise<TigCheckpointEntity> {
    const parent = input.parentCheckpointId ? await this.checkpoints.findOneBy({ id: input.parentCheckpointId }) : null;
    const marker = `manifest:${input.manifestTreeHash}`;
    const checkpoint = await this.checkpoints.save(this.checkpoints.create({
      ...input, driver: 'manifest', manifestTreeHash: input.manifestTreeHash,
      gitHeadSha: marker, treeSha: input.manifestTreeHash, checkpointCommitSha: marker,
      privateRef: marker, diffHash: createHash('sha256').update(`${parent?.manifestTreeHash ?? ''}\0${input.manifestTreeHash}`).digest('hex'),
    }));
    if (input.scopeId) await this.scopes.update(input.scopeId, {
      tigRootId: input.rootId, tigSessionId: input.sessionId, currentCheckpointId: checkpoint.id, gitHeadSha: null,
    });
    return checkpoint;
  }

  findById(id: string): Promise<TigCheckpointEntity | null> {
    return this.checkpoints.findOneBy({ id });
  }

  private async readRef(cwd: string, ref: string): Promise<string | null> {
    const result = await ExecHelper.execFile('git', ['rev-parse', '--verify', ref], { cwd, timeout: 10_000 });
    return result.exitCode === 0 ? result.stdout.trim() : null;
  }

  private tigIdentityEnv(): NodeJS.ProcessEnv {
    return {
      ...process.env,
      GIT_AUTHOR_NAME: 'Lilka TIG',
      GIT_AUTHOR_EMAIL: 'tig@local.lilka',
      GIT_COMMITTER_NAME: 'Lilka TIG',
      GIT_COMMITTER_EMAIL: 'tig@local.lilka',
    };
  }

  private privateRef(input: CaptureTigCheckpointInput): string {
    const repository = createHash('sha256').update(input.repositoryId).digest('hex').slice(0, 16);
    const owner = input.scopeId ? `scopes/${input.scopeId}` : `roots/${input.rootId}`;
    if (!/^[a-zA-Z0-9/_-]+$/.test(owner)) throw new Error('Identidade TIG inválida para ref privada.');
    return `refs/tig/${owner}/${repository}`;
  }

  private async git(cwd: string, args: string[], env = process.env): Promise<string> {
    const result = await ExecHelper.execFile('git', args, { cwd, env, timeout: 60_000 });
    if (result.exitCode !== 0) throw new Error(result.stderr.trim() || `git ${args[0]} falhou`);
    return result.stdout.trim();
  }
}
