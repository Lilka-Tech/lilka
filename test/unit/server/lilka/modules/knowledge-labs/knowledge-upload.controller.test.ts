import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, readdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { KNOWLEDGE_MAX_SOURCE_BYTES } from '@/server/lilka/knowledge-labs/domain/knowledge-source-limits';
import {
  detectKnowledgeMime,
  isKnowledgeMimeCompatible,
  KnowledgeUploadController,
  sanitizeKnowledgeFilename,
} from '@/server/lilka/knowledge-labs/inbound/controllers/knowledge-upload.controller';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('Knowledge managed upload validation', () => {
  it('removes traversal and unsafe characters from filenames', () => {
    expect(sanitizeKnowledgeFilename('../../ relatório final?.pdf')).toBe('relat_rio_final_.pdf');
  });

  it('uses magic bytes instead of trusting a disguised extension', () => {
    expect(detectKnowledgeMime(Buffer.from('%PDF-1.7'), '.txt')).toBe('application/pdf');
    expect(isKnowledgeMimeCompatible('application/pdf', '.txt')).toBeFalse();
    expect(isKnowledgeMimeCompatible('application/pdf', '.pdf')).toBeTrue();
    expect(detectKnowledgeMime(Buffer.from([0, 1, 2, 3]), '.pdf')).toBeNull();
  });

  it('recognizes legacy XLS compound documents but rejects other compound binaries', () => {
    const compound = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    expect(detectKnowledgeMime(compound, '.xls')).toBe('application/vnd.ms-excel');
    expect(detectKnowledgeMime(compound, '.exe')).toBeNull();
  });

  it('does not accept ordinary text disguised as a binary or unsupported format', () => {
    expect(isKnowledgeMimeCompatible('text/plain', '.pdf')).toBeFalse();
    expect(isKnowledgeMimeCompatible('text/plain', '.exe')).toBeFalse();
    expect(isKnowledgeMimeCompatible('text/plain', '.ts')).toBeTrue();
  });

  it('rejects a managed upload directory that is a symlink outside the project', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'lilka-upload-scope-'));
    const outside = await mkdtemp(join(tmpdir(), 'lilka-upload-outside-'));
    temporaryDirectories.push(projectRoot, outside);
    await symlink(outside, join(projectRoot, '.agents'));
    let handler: ((request: unknown, reply: unknown) => Promise<unknown>) | undefined;
    let persisted = false;
    const fastify = {
      hasContentTypeParser: () => true,
      addContentTypeParser: () => undefined,
      post: (_path: string, _options: unknown, registered: typeof handler) => {
        handler = registered;
      },
    };
    const controller = new KnowledgeUploadController(
      { httpAdapter: { getInstance: () => fastify } } as never,
      { query: async () => [{ localFolderPath: projectRoot }] } as never,
      { assertLabInProject: async () => undefined } as never,
      {
        execute: async () => {
          persisted = true;
          return { id: 'source', name: 'notes.txt', status: 'pending' };
        },
      } as never,
    );
    controller.onModuleInit();
    const response: { status?: number } = {};
    const reply = {
      status: (status: number) => {
        response.status = status;
        return { send: (body: unknown) => body };
      },
    };
    await handler!(
      {
        params: { projectId: '00000000-0000-4000-8000-000000000001', labId: '00000000-0000-4000-8000-000000000002' },
        query: { filename: 'notes.txt' },
        body: Readable.from([Buffer.from('private scope')]),
      },
      reply,
    );
    expect(response.status).toBe(403);
    expect(persisted).toBeFalse();
    expect(await readdir(outside)).toEqual([]);
  });

  it('recognizes the OCR and spreadsheet formats advertised by the extractor', () => {
    const webp = Buffer.from('524946460c00000057454250', 'hex');
    const tiff = Buffer.from('49492a0008000000', 'hex');
    expect(detectKnowledgeMime(webp, '.webp')).toBe('image/webp');
    expect(isKnowledgeMimeCompatible('image/webp', '.webp')).toBeTrue();
    expect(detectKnowledgeMime(tiff, '.tiff')).toBe('image/tiff');
    expect(isKnowledgeMimeCompatible('image/tiff', '.tif')).toBeTrue();
    expect(detectKnowledgeMime(Buffer.from([0x50, 0x4b, 0x03, 0x04]), '.xlsm')).toBe('application/vnd.ms-excel.sheet.macroEnabled.12');
    expect(isKnowledgeMimeCompatible('application/vnd.ms-excel.sheet.macroEnabled.12', '.xlsm')).toBeTrue();
  });
  it('allows a valid UTF-8 character split by the sniffing window', () => {
    const header = Buffer.concat([Buffer.from('a'.repeat(8191)), Buffer.from('á')]).subarray(0, 8192);
    expect(detectKnowledgeMime(header, '.txt')).toBe('text/plain');
  });

  it('uses the same 25 MiB boundary as the extractor', () => {
    expect(KNOWLEDGE_MAX_SOURCE_BYTES).toBe(25 * 1024 * 1024);
  });

  it('removes the promoted managed file when source creation rolls back', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'lilka-upload-rollback-'));
    temporaryDirectories.push(projectRoot);
    let handler: ((request: unknown, reply: unknown) => Promise<unknown>) | undefined;
    const fastify = {
      hasContentTypeParser: () => true,
      addContentTypeParser: () => undefined,
      post: (_path: string, _options: unknown, registered: typeof handler) => {
        handler = registered;
      },
    };
    const controller = new KnowledgeUploadController(
      { httpAdapter: { getInstance: () => fastify } } as never,
      { query: async () => [{ localFolderPath: projectRoot }] } as never,
      { assertLabInProject: async () => undefined } as never,
      {
        execute: async () => {
          throw new Error('source persistence failed');
        },
      } as never,
    );
    controller.onModuleInit();
    const response: { status?: number; body?: unknown } = {};
    const reply = {
      status: (status: number) => {
        response.status = status;
        return { send: (body: unknown) => (response.body = body) };
      },
    };
    await handler?.(
      {
        params: { projectId: '00000000-0000-4000-8000-000000000001', labId: '00000000-0000-4000-8000-000000000002' },
        query: { filename: 'notes.txt' },
        body: Readable.from([Buffer.from('valid text')]),
      },
      reply,
    );
    const uploadDirectory = join(projectRoot, '.agents', 'knowledges', 'uploads', '00000000-0000-4000-8000-000000000002');
    expect(response.status).toBe(422);
    expect(await readdir(uploadDirectory)).toEqual([]);
  });
});
