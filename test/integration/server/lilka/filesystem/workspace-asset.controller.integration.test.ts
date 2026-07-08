import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import { WorkspaceAssetController } from '@/server/lilka/filesystem/inbound/controllers/workspace-asset.controller';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

// Minimal stub matching the PinoLogger surface used by the classes under test.
const noopLogger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
  trace() {},
  fatal() {},
} as unknown as ConstructorParameters<typeof FileValidationService>[0];

let app: FastifyInstance;
let baseDir: string;
let projectRoot: string;
let insideFile: string;
let outsideFile: string;

function assetUrl(params: Record<string, string>): string {
  const query = new URLSearchParams(params).toString();
  return `/api/workspace-asset?${query}`;
}

beforeAll(async () => {
  baseDir = realpathSync(mkdtempSync(join(tmpdir(), 'lilka-asset-')));
  projectRoot = join(baseDir, 'project');
  mkdirSync(projectRoot, { recursive: true });
  insideFile = join(projectRoot, 'hello.txt');
  writeFileSync(insideFile, 'ola mundo');
  outsideFile = join(baseDir, 'secret.txt');
  writeFileSync(outsideFile, 'segredo');

  app = Fastify();
  const fileValidation = new FileValidationService(noopLogger);
  const host = { httpAdapter: { getInstance: () => app } } as unknown as ConstructorParameters<typeof WorkspaceAssetController>[1];
  const controller = new WorkspaceAssetController(noopLogger, host, fileValidation);
  controller.onModuleInit();
  await app.ready();
});

afterAll(async () => {
  await app.close();
  rmSync(baseDir, { recursive: true, force: true });
});

describe('WorkspaceAssetController — GET /api/workspace-asset', () => {
  it('streams a file inside the project boundary with the right headers', async () => {
    const res = await app.inject({ method: 'GET', url: assetUrl({ path: insideFile, projectRoot }) });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.headers['accept-ranges']).toBe('bytes');
    expect(res.payload).toBe('ola mundo');
  });

  it('serves partial content for Range requests', async () => {
    const res = await app.inject({ method: 'GET', url: assetUrl({ path: insideFile, projectRoot }), headers: { range: 'bytes=0-2' } });
    expect(res.statusCode).toBe(206);
    expect(res.headers['content-range']).toBe('bytes 0-2/9');
    expect(res.payload).toBe('ola');
  });

  it('adds a Content-Disposition attachment header when download=1', async () => {
    const res = await app.inject({ method: 'GET', url: assetUrl({ path: insideFile, projectRoot, download: '1' }) });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toContain('attachment');
  });

  it('rejects requests without a path parameter', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/workspace-asset' });
    expect(res.statusCode).toBe(400);
  });

  it('blocks a file outside the project boundary', async () => {
    const res = await app.inject({ method: 'GET', url: assetUrl({ path: outsideFile, projectRoot }) });
    expect(res.statusCode).toBe(403);
    expect(res.payload).not.toContain('segredo');
  });

  it('blocks path traversal attempts that escape the boundary', async () => {
    const traversal = join(projectRoot, '..', 'secret.txt');
    const res = await app.inject({ method: 'GET', url: assetUrl({ path: traversal, projectRoot }) });
    expect(res.statusCode).toBe(403);
    expect(res.payload).not.toContain('segredo');
  });

  it('returns an error for a non-existent file inside the boundary', async () => {
    const res = await app.inject({ method: 'GET', url: assetUrl({ path: join(projectRoot, 'nope.txt'), projectRoot }) });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
  });

  it('refuses to stream a directory', async () => {
    const res = await app.inject({ method: 'GET', url: assetUrl({ path: projectRoot, projectRoot }) });
    expect(res.statusCode).toBe(400);
  });

  it('allows any existing file when no projectRoot boundary is provided (global Code)', async () => {
    const res = await app.inject({ method: 'GET', url: assetUrl({ path: outsideFile }) });
    expect(res.statusCode).toBe(200);
    expect(res.payload).toBe('segredo');
  });
});
