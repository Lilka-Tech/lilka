import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TigFilesystemContract } from '../contracts/tig-filesystem.contract';
import { TigPrivateGitContract } from '../contracts/tig-private-git.contract';
import { TigCheckpointEntity } from '../entities/tig-checkpoint.entity';
import { TigRootMemberEntity } from '../entities/tig-root-member.entity';

@Injectable()
export class TigWorkspaceLayoutService {
  constructor(
    @InjectRepository(TigRootMemberEntity) private readonly members: Repository<TigRootMemberEntity>,
    @InjectRepository(TigCheckpointEntity) private readonly checkpoints: Repository<TigCheckpointEntity>,
    private readonly filesystem: TigFilesystemContract,
    private readonly git: TigPrivateGitContract,
  ) {}

  async ensureRootMaterialized(projectId: string, member: TigRootMemberEntity): Promise<TigRootMemberEntity> {
    const repository = await this.filesystem.realpath(member.repositoryPath);
    const current = (await this.filesystem.exists(member.materializedPath)) ? await this.filesystem.realpath(member.materializedPath) : null;
    if (current && current !== repository) return member;
    if (!member.currentCheckpointId) throw new Error(`TIG member ${member.id} has no checkpoint to materialize.`);
    const checkpoint = await this.checkpoints.findOneBy({ id: member.currentCheckpointId });
    if (!checkpoint) throw new Error(`TIG checkpoint ${member.currentCheckpointId} was not found.`);
    const target = this.rootPath(projectId, member.rootId, member.repositoryId);
    if (!(await this.filesystem.exists(target))) {
      await this.filesystem.ensureDirectory(dirname(target));
      await this.git.createDetachedWorktree(repository, target, checkpoint.checkpointCommitSha);
    }
    member.materializedPath = target;
    return this.members.save(member);
  }

  sessionPath(projectId: string, rootId: string, scopeId: string, repositoryId: string): string {
    return join(this.storageRoot(), this.segment(projectId), 'roots', this.segment(rootId), 'sessions', this.segment(scopeId), this.segment(repositoryId));
  }

  terminalBundlePath(projectId: string, rootId: string, terminalSessionId: string): string {
    return join(this.storageRoot(), this.segment(projectId), 'roots', this.segment(rootId), 'terminals', this.segment(terminalSessionId));
  }

  scopeBundlePath(projectId: string, rootId: string, scopeId: string): string {
    return join(this.storageRoot(), this.segment(projectId), 'roots', this.segment(rootId), 'scope-bundles', this.segment(scopeId));
  }

  rootCommonFilesPath(projectId: string, rootId: string): string {
    return join(this.storageRoot(), this.segment(projectId), 'roots', this.segment(rootId), 'common');
  }

  rootCommonManifestPath(projectId: string, rootId: string): string {
    return join(this.storageRoot(), this.segment(projectId), 'roots', this.segment(rootId), 'common-manifest.json');
  }

  terminalManifestPath(projectId: string, rootId: string, terminalSessionId: string): string {
    return join(this.storageRoot(), this.segment(projectId), 'roots', this.segment(rootId), 'terminal-manifests', `${this.segment(terminalSessionId)}.json`);
  }

  private rootPath(projectId: string, rootId: string, repositoryId: string): string {
    return join(this.storageRoot(), this.segment(projectId), 'roots', this.segment(rootId), 'members', this.segment(repositoryId));
  }

  storageRoot(): string {
    return resolve(process.env.LILKA_TIG_STORAGE_PATH ?? join(homedir(), '.lilka', 'tig'));
  }

  private segment(value: string): string {
    return createHash('sha256').update(value).digest('hex').slice(0, 24);
  }
}
