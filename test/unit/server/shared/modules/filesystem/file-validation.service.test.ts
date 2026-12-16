import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { workspaceBundleManifestPath, writeWorkspaceBundleManifest } from '@/server/shared/helpers/workspace-bundle.helper';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { createPinoLoggerMock } from '../../../../../utils/logger.mock';

describe('FileValidationService', () => {
  let workspaceRoot: string;
  let service: FileValidationService;

  beforeEach(async () => {
    workspaceRoot = await mkdtemp(join(tmpdir(), 'lilka-fs-'));
    service = new FileValidationService(createPinoLoggerMock() as any);
  });

  afterEach(async () => {
    await rm(workspaceRoot, { recursive: true, force: true });
  });

  test('allows reads for existing paths', async () => {
    const filePath = join(workspaceRoot, 'readable.txt');
    await writeFile(filePath, 'ok', 'utf-8');

    await expect(service.validatePath(filePath)).resolves.toBe(await realpath(filePath));
  });

  test('rejects missing paths', async () => {
    await expect(service.validatePath(join(workspaceRoot, 'missing.txt'))).rejects.toThrow('Invalid path');
  });

  test('validates new writable targets through the canonical parent path', async () => {
    const nestedDir = join(workspaceRoot, 'nested');
    await mkdir(nestedDir);

    await expect(service.validateWritablePath(join(nestedDir, 'created.txt'))).resolves.toBe(join(await realpath(nestedDir), 'created.txt'));
  });

  test('allows child paths whose names start with dots', async () => {
    await expect(service.validateWritablePath(join(workspaceRoot, '..config'))).resolves.toBe(join(await realpath(workspaceRoot), '..config'));
  });

  test('does not enforce workspace boundary when projectRoot is omitted', async () => {
    const filePath = join(workspaceRoot, 'readable.txt');
    await writeFile(filePath, 'ok', 'utf-8');

    await expect(service.validatePath(filePath)).resolves.toBe(await realpath(filePath));
  });

  test('rejects paths outside projectRoot when boundary is provided', async () => {
    const filePath = join(workspaceRoot, 'inside.txt');
    await writeFile(filePath, 'ok', 'utf-8');
    const outsidePath = join(tmpdir(), 'outside-boundary.txt');
    await writeFile(outsidePath, 'nope', 'utf-8');

    await expect(service.validatePath(filePath, workspaceRoot)).resolves.toBe(await realpath(filePath));
    await expect(service.validatePath(outsidePath, workspaceRoot)).rejects.toThrow('outside the workspace boundary');

    await rm(outsidePath, { force: true });
  });

  test('rejects symlink escapes outside projectRoot', async () => {
    const outsideDir = await mkdtemp(join(tmpdir(), 'lilka-outside-'));
    const outsideFile = join(outsideDir, 'secret.txt');
    await writeFile(outsideFile, 'secret', 'utf-8');

    const linkPath = join(workspaceRoot, 'escape-link');
    await symlink(outsideFile, linkPath);

    await expect(service.validatePath(linkPath, workspaceRoot)).rejects.toThrow('outside the workspace boundary');

    await rm(outsideDir, { recursive: true, force: true });
  });

  test('allows only declared repositories through a multi-repository workspace bundle', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'lilka-selected-repo-'));
    const unselected = await mkdtemp(join(tmpdir(), 'lilka-unselected-repo-'));
    const selectedFile = join(repository, 'selected.txt');
    const unselectedFile = join(unselected, 'secret.txt');
    await writeFile(selectedFile, 'selected');
    await writeFile(unselectedFile, 'secret');
    await symlink(repository, join(workspaceRoot, 'selected'), 'dir');
    await symlink(unselected, join(workspaceRoot, 'unselected'), 'dir');
    await writeWorkspaceBundleManifest(workspaceRoot, [await realpath(repository)]);

    await expect(service.validatePath(join(workspaceRoot, 'selected', 'selected.txt'), workspaceRoot)).resolves.toBe(await realpath(selectedFile));
    await expect(service.validatePath(join(workspaceRoot, 'unselected', 'secret.txt'), workspaceRoot)).rejects.toThrow('outside the workspace boundary');

    await rm(repository, { recursive: true, force: true });
    await rm(unselected, { recursive: true, force: true });
    await rm(workspaceBundleManifestPath(workspaceRoot), { force: true });
  });

  test('allows creating new files inside projectRoot boundary', async () => {
    const newFilePath = join(workspaceRoot, 'new-output.txt');

    await expect(service.validateWritablePath(newFilePath, workspaceRoot)).resolves.toBe(join(await realpath(workspaceRoot), 'new-output.txt'));
  });

  test('rejects deleting protected directories', () => {
    expect(() => service.assertCanDeleteDirectory(process.cwd())).toThrow('Refusing to delete protected directory');
  });

  test('caches the workspace root realpath instead of recomputing it on every call', async () => {
    const filePath = join(workspaceRoot, 'inside.txt');
    await writeFile(filePath, 'ok', 'utf-8');

    // Two calls against the same boundary root must reuse the very same in-flight/resolved
    // promise for the root's realpath: a fresh `realpath()` syscall is only issued once.
    const first = (service as unknown as { getCachedWorkspaceRootRealpath: (root: string) => Promise<string> }).getCachedWorkspaceRootRealpath(workspaceRoot);
    const second = (service as unknown as { getCachedWorkspaceRootRealpath: (root: string) => Promise<string> }).getCachedWorkspaceRootRealpath(workspaceRoot);

    expect(first).toBe(second);
    await expect(first).resolves.toBe(await realpath(workspaceRoot));

    // The boundary check itself still works correctly across repeated calls using the cache.
    await expect(service.validatePath(filePath, workspaceRoot)).resolves.toBe(await realpath(filePath));
    await expect(service.validatePath(filePath, workspaceRoot)).resolves.toBe(await realpath(filePath));
  });

  test('does not cache a failed workspace root realpath lookup', async () => {
    const missingRoot = join(workspaceRoot, 'does-not-exist');

    const cachedGetter = service as unknown as { getCachedWorkspaceRootRealpath: (root: string) => Promise<string> };
    await expect(cachedGetter.getCachedWorkspaceRootRealpath(missingRoot)).rejects.toThrow();

    // A retry after the root starts existing must succeed instead of replaying the cached failure.
    await mkdir(missingRoot);
    await expect(cachedGetter.getCachedWorkspaceRootRealpath(missingRoot)).resolves.toBe(await realpath(missingRoot));
  });

  test('allows read-only access inside isolated LILKA_AGENTS_HOME while blocking writes', async () => {
    const previousAgentsHome = process.env.LILKA_AGENTS_HOME;
    const isolatedAgentsHome = await mkdtemp(join(tmpdir(), 'lilka-dotagents-home-'));
    const probeDir = join(isolatedAgentsHome, 'probe');
    const probeFile = join(probeDir, 'memory-probe.md');
    await mkdir(probeDir, { recursive: true });
    await writeFile(probeFile, '# Probe\n', 'utf-8');
    process.env.LILKA_AGENTS_HOME = isolatedAgentsHome;

    try {
      const resolved = await service.validatePath(probeFile, workspaceRoot);
      expect(resolved).toBe(await realpath(probeFile));
      await expect(service.validateWritablePath(probeFile, workspaceRoot)).rejects.toThrow(/outside the workspace boundary|read-only|escapes/i);
    } finally {
      if (previousAgentsHome === undefined) delete process.env.LILKA_AGENTS_HOME;
      else process.env.LILKA_AGENTS_HOME = previousAgentsHome;
      await rm(isolatedAgentsHome, { recursive: true, force: true });
    }
  });
});
