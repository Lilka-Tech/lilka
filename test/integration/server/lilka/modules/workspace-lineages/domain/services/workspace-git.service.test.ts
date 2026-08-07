import { afterEach, beforeEach, describe, expect, it, setDefaultTimeout } from 'bun:test';

setDefaultTimeout(120_000);

import { existsSync, realpathSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { WorkspaceGitService } from '@/server/lilka/workspace-lineages/domain/services/workspace-git.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const logger = createPinoLoggerMock() as any;

// Under heavy parallel test load, git processes may be slower than the default
// 30s BashAdapter timeout. Increase it for tests.
(BashAdapter as any).DEFAULT_TIMEOUT = 120_000;

describe('WorkspaceGitService', { timeout: 120_000 }, () => {
  let repositoryPath: string;
  let bash: BashAdapter;
  let service: WorkspaceGitService;

  beforeEach(async () => {
    repositoryPath = realpathSync(await mkdtemp(join(tmpdir(), 'lilka-workspace-promotion-')));
    bash = new BashAdapter(logger);
    service = new WorkspaceGitService(bash, logger);
    await bash.runBashWithArgs('git', ['init', '-b', 'main'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['config', 'user.email', 'lilka-test@example.com'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['config', 'user.name', 'Lilka Test'], undefined, undefined, repositoryPath);
    await writeFile(join(repositoryPath, 'shared.txt'), 'base\n');
    await bash.runBashWithArgs('git', ['add', 'shared.txt'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'base'], undefined, undefined, repositoryPath);
  });

  afterEach(async () => {
    await rm(repositoryPath, { recursive: true, force: true });
  });

  it('promotes an exact revision SHA without checking out a moving source branch', async () => {
    await bash.runBashWithArgs('git', ['branch', 'revision'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['checkout', 'revision'], undefined, undefined, repositoryPath);
    await writeFile(join(repositoryPath, 'revision.txt'), 'revision\n');
    await bash.runBashWithArgs('git', ['add', 'revision.txt'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'revision'], undefined, undefined, repositoryPath);
    const revisionSha = await service.resolveCommit(repositoryPath);
    await bash.runBashWithArgs('git', ['checkout', 'main'], undefined, undefined, repositoryPath);
    const destinationSha = await service.resolveCommit(repositoryPath);

    await service.assertMergeable(repositoryPath, destinationSha, revisionSha);
    const promotedSha = await service.promoteRevisionAtomically(repositoryPath, 'main', destinationSha, revisionSha);

    expect(promotedSha).not.toBe(destinationSha);
    expect(await service.isAncestor(repositoryPath, revisionSha, promotedSha)).toBe(true);
    expect(await service.currentBranch(repositoryPath)).toBe('main');
    expect(await service.hasUncommittedChanges(repositoryPath)).toBe(false);
    expect(existsSync(join(repositoryPath, 'revision.txt'))).toBe(true);
    expect(existsSync(join(repositoryPath, '.git', 'MERGE_HEAD'))).toBe(false);
  });

  it('detects a conflict without modifying the destination tree or HEAD', async () => {
    await bash.runBashWithArgs('git', ['branch', 'revision'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['checkout', 'revision'], undefined, undefined, repositoryPath);
    await writeFile(join(repositoryPath, 'shared.txt'), 'revision change\n');
    await bash.runBashWithArgs('git', ['add', 'shared.txt'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'revision conflict'], undefined, undefined, repositoryPath);
    const revisionSha = await service.resolveCommit(repositoryPath);

    await bash.runBashWithArgs('git', ['checkout', 'main'], undefined, undefined, repositoryPath);
    await writeFile(join(repositoryPath, 'shared.txt'), 'destination change\n');
    await bash.runBashWithArgs('git', ['add', 'shared.txt'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'destination conflict'], undefined, undefined, repositoryPath);
    const destinationBefore = await service.resolveCommit(repositoryPath);

    await expect(service.assertMergeable(repositoryPath, destinationBefore, revisionSha)).rejects.toThrow();

    expect(await service.resolveCommit(repositoryPath)).toBe(destinationBefore);
    expect(await service.hasUncommittedChanges(repositoryPath)).toBe(false);
    expect(await service.currentBranch(repositoryPath)).toBe('main');
    expect(existsSync(join(repositoryPath, '.git', 'MERGE_HEAD'))).toBe(false);
  });

  it('uses compare-and-swap so concurrent promotion attempts cannot overwrite one another', async () => {
    await bash.runBashWithArgs('git', ['branch', 'revision-a'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['checkout', 'revision-a'], undefined, undefined, repositoryPath);
    await writeFile(join(repositoryPath, 'a.txt'), 'a\n');
    await bash.runBashWithArgs('git', ['add', 'a.txt'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'revision a'], undefined, undefined, repositoryPath);
    const revisionA = await service.resolveCommit(repositoryPath);

    await bash.runBashWithArgs('git', ['checkout', 'main'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['branch', 'revision-b'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['checkout', 'revision-b'], undefined, undefined, repositoryPath);
    await writeFile(join(repositoryPath, 'b.txt'), 'b\n');
    await bash.runBashWithArgs('git', ['add', 'b.txt'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'revision b'], undefined, undefined, repositoryPath);
    const revisionB = await service.resolveCommit(repositoryPath);
    await bash.runBashWithArgs('git', ['checkout', 'main'], undefined, undefined, repositoryPath);
    const destinationSha = await service.resolveCommit(repositoryPath, 'main');

    const results = await Promise.allSettled([
      service.promoteRevisionAtomically(repositoryPath, 'main', destinationSha, revisionA),
      service.promoteRevisionAtomically(repositoryPath, 'main', destinationSha, revisionB),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const finalSha = await service.resolveCommit(repositoryPath, 'main');
    expect((await service.isAncestor(repositoryPath, revisionA, finalSha)) || (await service.isAncestor(repositoryPath, revisionB, finalSha))).toBe(true);
    expect(await service.hasUncommittedChanges(repositoryPath)).toBe(false);
    expect(existsSync(join(repositoryPath, '.git', 'MERGE_HEAD'))).toBe(false);
  });
});
