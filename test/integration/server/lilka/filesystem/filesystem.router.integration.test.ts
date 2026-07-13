import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { TRPCError } from '@trpc/server';
import { FilesystemRouter } from '@/server/lilka/filesystem/inbound/routers/filesystem.router';
import { createTestApp, modules } from '../setup';

let app: any;
let filesystemRouter: FilesystemRouter;
const testDir = path.join(process.cwd(), 'scratch/test-fs-router');

beforeAll(async () => {
  ({ app } = await createTestApp([modules.filesystem]));
  filesystemRouter = app.get(FilesystemRouter);
  await fs.mkdir(testDir, { recursive: true });
});

afterAll(async () => {
  await app.close();
  await fs.rm(testDir, { recursive: true, force: true });
});

describe('FilesystemRouter integration', () => {
  const filePath = path.join(testDir, 'test.txt');

  it('writes and reads a file through router', async () => {
    // Create file first since validatePath requires existing paths
    await fs.writeFile(filePath, '');
    const writeResult = await filesystemRouter.writeFile({
      path: filePath,
      content: 'Hello from router test',
    });
    expect(writeResult).toBeDefined();
    expect(writeResult.path).toBe(filePath);

    const readResult = await filesystemRouter.readFile({ path: filePath });
    expect(readResult).toBeDefined();
    const content = readResult.content?.toString() ?? readResult.stringContent;
    expect(content).toBe('Hello from router test');
  });

  it('lists directory through router', async () => {
    const result = await filesystemRouter.listDirectory({ path: testDir });
    expect(Array.isArray(result)).toBe(true);
    expect(result.length).toBeGreaterThanOrEqual(1);
    expect(result.some((c) => c.name === 'test.txt')).toBe(true);
  });

  it('gets file stat through router', async () => {
    const stat = await filesystemRouter.getFileStat({ path: filePath });
    expect(stat.isFile).toBe(true);
    expect(stat.size).toBeGreaterThan(0);
  });

  it('moves a file through router', async () => {
    const source = path.join(testDir, 'to-move.txt');
    const dest = path.join(testDir, 'moved.txt');
    await fs.writeFile(source, 'move me');
    // validatePath requires destination to exist (uses realpathSync)
    await fs.writeFile(dest, '');
    const moveResult = await filesystemRouter.movePath({
      sourcePath: source,
      destinationPath: dest,
    });
    expect(moveResult).toBeDefined();

    const checkNew = await filesystemRouter.getFileStat({ path: dest });
    expect(checkNew.isFile).toBe(true);
  });

  it('copies a file through router', async () => {
    const source = path.join(testDir, 'copy-source.txt');
    const destination = path.join(testDir, 'copy-target.txt');
    await fs.writeFile(source, 'copy me');

    const copyResult = await filesystemRouter.copyPath({ sourcePath: source, destinationPath: destination });
    expect(copyResult).toBeDefined();

    const copied = await filesystemRouter.readFile({ path: destination });
    expect(copied.stringContent).toBe('copy me');
  });

  it('deletes a file through router', async () => {
    const tempFile = path.join(testDir, 'to-delete.txt');
    await fs.writeFile(tempFile, 'bye');

    const deleteResult = await filesystemRouter.deleteFile({ path: tempFile });
    expect(deleteResult).toBeDefined();
    expect(deleteResult.success).toBe(true);

    await expect(filesystemRouter.getFileStat({ path: tempFile })).rejects.toThrow();
  });

  it('maps a non-existent path to a 4xx TRPCError instead of INTERNAL_SERVER_ERROR', async () => {
    const missingPath = path.join(testDir, 'does-not-exist.txt');

    let caught: unknown;
    try {
      await filesystemRouter.readFile({ path: missingPath });
    } catch (error) {
      caught = error;
    }

    // validatePath rejects the missing path before the adapter runs (BAD_REQUEST),
    // so the guarantee is a mapped 4xx TRPCError, never 500 / INTERNAL_SERVER_ERROR.
    expect(caught).toBeInstanceOf(TRPCError);
    expect((caught as TRPCError).code).not.toBe('INTERNAL_SERVER_ERROR');
  });

  it('maps reading a directory as a file to a BAD_REQUEST TRPCError', async () => {
    let caught: unknown;
    try {
      await filesystemRouter.readFile({ path: testDir });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(TRPCError);
    expect((caught as TRPCError).code).toBe('BAD_REQUEST');
  });

  it('lists a directory with a lean shape (name/path/isDirectory only, no stat metadata)', async () => {
    const leanDir = path.join(testDir, 'lean-listing');
    await fs.mkdir(leanDir, { recursive: true });
    await fs.writeFile(path.join(leanDir, 'file.txt'), 'hi');
    await fs.mkdir(path.join(leanDir, 'subdir'));

    const result = await filesystemRouter.listDirectory({ path: leanDir });
    expect(Array.isArray(result)).toBe(true);
    expect(result).toHaveLength(2);
    for (const entry of result) {
      expect(Object.keys(entry).sort()).toEqual(['isDirectory', 'name', 'path']);
    }
    const file = result.find((entry) => entry.name === 'file.txt');
    const dir = result.find((entry) => entry.name === 'subdir');
    expect(file?.isDirectory).toBe(false);
    expect(dir?.isDirectory).toBe(true);
  });

  it('resolves a symlinked directory as a directory in the lean listing', async () => {
    const leanDir = path.join(testDir, 'lean-listing-symlink');
    const realSubdir = path.join(testDir, 'lean-listing-symlink-target');
    await fs.mkdir(leanDir, { recursive: true });
    await fs.mkdir(realSubdir, { recursive: true });
    await fs.symlink(realSubdir, path.join(leanDir, 'linked-dir'));

    const result = await filesystemRouter.listDirectory({ path: leanDir });
    const linked = result.find((entry) => entry.name === 'linked-dir');
    expect(linked?.isDirectory).toBe(true);
  });

  describe('project boundary enforcement (projectRoot)', () => {
    let projectRoot: string;
    let outsideDir: string;

    beforeAll(async () => {
      projectRoot = path.join(testDir, 'boundary-project');
      await fs.mkdir(projectRoot, { recursive: true });
      await fs.writeFile(path.join(projectRoot, 'inside.txt'), 'inside');

      outsideDir = await fs.mkdtemp(path.join(tmpdir(), 'lilka-boundary-outside-'));
      await fs.writeFile(path.join(outsideDir, 'secret.txt'), 'secret');
    });

    afterAll(async () => {
      await fs.rm(outsideDir, { recursive: true, force: true });
    });

    it('allows listing/reading paths inside the configured projectRoot', async () => {
      const listing = await filesystemRouter.listDirectory({ path: projectRoot, projectRoot });
      expect(listing.some((entry) => entry.name === 'inside.txt')).toBe(true);

      const read = await filesystemRouter.readFile({ path: path.join(projectRoot, 'inside.txt'), projectRoot });
      expect(read.stringContent).toBe('inside');
    });

    it('rejects listing a directory outside projectRoot via "../" traversal', async () => {
      let caught: unknown;
      try {
        await filesystemRouter.listDirectory({ path: path.join(projectRoot, '..'), projectRoot });
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(TRPCError);
      expect((caught as TRPCError).code).not.toBe('INTERNAL_SERVER_ERROR');
    });

    it('rejects reading an absolute path outside projectRoot even without "../"', async () => {
      let caught: unknown;
      try {
        await filesystemRouter.readFile({ path: path.join(outsideDir, 'secret.txt'), projectRoot });
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(TRPCError);
    });

    it('rejects a symlink inside projectRoot that escapes to a path outside it', async () => {
      const escapeLinkPath = path.join(projectRoot, 'escape-link');
      await fs.symlink(path.join(outsideDir, 'secret.txt'), escapeLinkPath);

      let caught: unknown;
      try {
        await filesystemRouter.readFile({ path: escapeLinkPath, projectRoot });
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(TRPCError);

      await fs.rm(escapeLinkPath, { force: true });
    });

    it('never leaks sibling folders next to projectRoot in a directory listing', async () => {
      const siblingDir = path.join(testDir, 'boundary-project-sibling');
      await fs.mkdir(siblingDir, { recursive: true });
      await fs.writeFile(path.join(siblingDir, 'sibling-only.txt'), 'nope');

      const listing = await filesystemRouter.listDirectory({ path: projectRoot, projectRoot });
      expect(listing.some((entry) => entry.name === 'boundary-project-sibling' || entry.name === 'sibling-only.txt')).toBe(false);

      await fs.rm(siblingDir, { recursive: true, force: true });
    });
  });
});
