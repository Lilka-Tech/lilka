import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { invalidateGitRepositoryDiscoveryCache } from '@/server/shared/helpers/git-workspace.helper';
import { ProjectGitBoundaryService } from '../../services/project-git-boundary.service';
import type { GitCommandResult } from '../contracts/git-service.contract';
import { GitServiceContract } from '../contracts/git-service.contract';
import { GitBranchValidationService } from '../services/git-branch-validation.service';

@Injectable()
export class CheckoutRepositoryBranchUseCase {
  constructor(
    @InjectPinoLogger(CheckoutRepositoryBranchUseCase.name)
    private readonly logger: PinoLogger,
    private readonly boundary: ProjectGitBoundaryService,
    private readonly gitService: GitServiceContract,
    private readonly validation: GitBranchValidationService,
  ) {}

  async execute(data: { projectId: string; repositoryPath: string; branch: string }): Promise<GitCommandResult> {
    this.logger.info('Checking out branch %s for project %s', data.branch, data.projectId);
    const { projectRoot, repositoryPath } = await this.boundary.resolveRepository(data.projectId, data.repositoryPath);
    const branch = this.validation.sanitizeBranchName(data.branch);
    const result = await this.gitService.checkoutBranch(repositoryPath, branch);
    await invalidateGitRepositoryDiscoveryCache(projectRoot);
    return result;
  }
}

@Injectable()
export class CreateRepositoryBranchUseCase {
  constructor(
    @InjectPinoLogger(CreateRepositoryBranchUseCase.name)
    private readonly logger: PinoLogger,
    private readonly boundary: ProjectGitBoundaryService,
    private readonly gitService: GitServiceContract,
    private readonly validation: GitBranchValidationService,
  ) {}

  async execute(data: { projectId: string; repositoryPath: string; name: string; startPoint?: string }): Promise<GitCommandResult> {
    this.logger.info('Creating branch %s for project %s', data.name, data.projectId);
    const { projectRoot, repositoryPath } = await this.boundary.resolveRepository(data.projectId, data.repositoryPath);
    const name = this.validation.sanitizeBranchName(data.name);
    const startPoint = data.startPoint ? this.validation.sanitizeBranchName(data.startPoint) : undefined;
    const result = await this.gitService.createBranch(repositoryPath, name, startPoint);
    await invalidateGitRepositoryDiscoveryCache(projectRoot);
    return result;
  }
}

@Injectable()
export class PullRepositoryUseCase {
  constructor(
    @InjectPinoLogger(PullRepositoryUseCase.name)
    private readonly logger: PinoLogger,
    private readonly boundary: ProjectGitBoundaryService,
    private readonly gitService: GitServiceContract,
    private readonly validation: GitBranchValidationService,
  ) {}

  async execute(data: { projectId: string; repositoryPath: string; remote?: string; branch?: string }): Promise<GitCommandResult> {
    this.logger.info('Pulling repository for project %s', data.projectId);
    const { projectRoot, repositoryPath } = await this.boundary.resolveRepository(data.projectId, data.repositoryPath);
    const remote = data.remote ? this.validation.sanitizeRemoteName(data.remote) : undefined;
    const branch = data.branch ? this.validation.sanitizeBranchName(data.branch) : undefined;
    const result = await this.gitService.pullRepository(repositoryPath, remote, branch);
    await invalidateGitRepositoryDiscoveryCache(projectRoot);
    return result;
  }
}

@Injectable()
export class PushRepositoryUseCase {
  constructor(
    @InjectPinoLogger(PushRepositoryUseCase.name)
    private readonly logger: PinoLogger,
    private readonly boundary: ProjectGitBoundaryService,
    private readonly gitService: GitServiceContract,
    private readonly validation: GitBranchValidationService,
  ) {}

  async execute(data: {
    projectId: string;
    repositoryPath: string;
    remote?: string;
    branch?: string;
    setUpstream?: boolean;
    force?: boolean;
    forceWithLease?: boolean;
  }): Promise<GitCommandResult> {
    this.logger.info('Pushing repository for project %s', data.projectId);
    const { projectRoot, repositoryPath } = await this.boundary.resolveRepository(data.projectId, data.repositoryPath);
    const remote = data.remote ? this.validation.sanitizeRemoteName(data.remote) : undefined;
    const branch = data.branch ? this.validation.sanitizeBranchName(data.branch) : undefined;
    const result = await this.gitService.pushRepository(repositoryPath, remote, branch, {
      setUpstream: data.setUpstream ?? false,
      force: data.force ?? false,
      forceWithLease: data.forceWithLease ?? false,
    });
    await invalidateGitRepositoryDiscoveryCache(projectRoot);
    return result;
  }
}

@Injectable()
export class CommitRepositoryUseCase {
  constructor(
    @InjectPinoLogger(CommitRepositoryUseCase.name)
    private readonly logger: PinoLogger,
    private readonly boundary: ProjectGitBoundaryService,
    private readonly gitService: GitServiceContract,
    private readonly validation: GitBranchValidationService,
  ) {}

  async execute(data: { projectId: string; repositoryPath: string; message: string }): Promise<GitCommandResult> {
    this.logger.info('Committing repository for project %s', data.projectId);
    const { projectRoot, repositoryPath } = await this.boundary.resolveRepository(data.projectId, data.repositoryPath);
    const message = this.validation.sanitizeCommitMessage(data.message);
    const result = await this.gitService.commitRepository(repositoryPath, message);
    await invalidateGitRepositoryDiscoveryCache(projectRoot);
    return result;
  }
}
