import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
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
    // Write
    const writeResult = await filesystemRouter.writeFile({
      path: filePath,
      content: 'Hello from router test',
    });
    expect(writeResult.success).toBe(true);

    // Read
    const readResult = await filesystemRouter.readFile({ path: filePath });
    expect(readResult).toBe('Hello from router test');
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
    const newPath = path.join(testDir, 'moved.txt');
    const moveResult = await filesystemRouter.moveFile({
      source: filePath,
      destination: newPath,
    });
    expect(moveResult.success).toBe(true);

    const checkNew = await filesystemRouter.getFileStat({ path: newPath });
    expect(checkNew.isFile).toBe(true);
  });

  it('copies a file through router', async () => {
    const source = path.join(testDir, 'copy-source.txt');
    const destination = path.join(testDir, 'copy-target.txt');
    await filesystemRouter.writeFile({ path: source, content: 'copy me' });

    const copyResult = await filesystemRouter.copyPath({ source, destination });
    expect(copyResult.success).toBe(true);

    const copied = await filesystemRouter.readFile({ path: destination });
    expect(copied).toBe('copy me');
  });

  it('deletes a file through router', async () => {
    const tempFile = path.join(testDir, 'to-delete.txt');
    await filesystemRouter.writeFile({ path: tempFile, content: 'bye' });

    const deleteResult = await filesystemRouter.deleteFile({ path: tempFile });
    expect(deleteResult.success).toBe(true);

    await expect(filesystemRouter.getFileStat({ path: tempFile })).rejects.toThrow();
  });
});
