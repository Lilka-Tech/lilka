import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, open, realpath, rename, rm, stat } from 'node:fs/promises';
import { basename, extname, join, resolve, sep } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { HttpException, Inject, Injectable, type OnModuleInit, Optional } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import type { FastifyInstance } from 'fastify';
import { DataSource } from 'typeorm';
import { DOTAGENTS_LAYOUT } from '@/server/shared/dotagents';
import { KnowledgeSourceType } from '@/server/shared/enums/knowledge-labs/knowledge-source-type.enum';
import { HARNESS_DIRECTORY_NAME } from '@/server/shared/schemas/harness-git.schema';
import type { UUID } from '@/server/shared/types/uuid';
import { KNOWLEDGE_MAX_SOURCE_BYTES } from '../../domain/knowledge-source-limits';
import { KnowledgeAccessPolicyService } from '../../domain/services/knowledge-access-policy.service';
import { KnowledgeUploadAttemptService } from '../../domain/services/knowledge-upload-attempt.service';
import { AddKnowledgeSourceUseCase } from '../../domain/use-cases/add-knowledge-source.use-case';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_UPLOAD_BYTES = KNOWLEDGE_MAX_SOURCE_BYTES;

export function sanitizeKnowledgeFilename(value: string): string {
  const safe = basename(value)
    .normalize('NFKC')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^[._]+/, '');
  return safe.slice(0, 180) || `upload-${Date.now()}`;
}

export function detectKnowledgeMime(header: Buffer, extension: string): string | null {
  if (header.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  if (header.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    if (extension === '.docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    if (extension === '.pptx') return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    if (extension === '.xlsx') return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    if (extension === '.xlsm') return 'application/vnd.ms-excel.sheet.macroEnabled.12';
    return 'application/zip';
  }
  if (header.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) {
    if (extension === '.xls') return 'application/vnd.ms-excel';
    return null;
  }
  if (header.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (header.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (header.subarray(0, 6).toString() === 'GIF87a' || header.subarray(0, 6).toString() === 'GIF89a') return 'image/gif';
  if (header.subarray(0, 4).toString() === 'RIFF' && header.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (header.subarray(0, 4).equals(Buffer.from([0x49, 0x49, 0x2a, 0])) || header.subarray(0, 4).equals(Buffer.from([0x4d, 0x4d, 0, 0x2a]))) return 'image/tiff';
  if (header.includes(0)) return null;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(header, { stream: true });
  } catch {
    return null;
  }
  return extension === '.md' ? 'text/markdown' : extension === '.csv' ? 'text/csv' : extension === '.tsv' ? 'text/tab-separated-values' : 'text/plain';
}

export function isKnowledgeMimeCompatible(mimeType: string, extension: string): boolean {
  const allowed: Record<string, string[]> = {
    'application/pdf': ['.pdf'],
    'application/vnd.ms-excel': ['.xls'],
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx'],
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
    'application/vnd.ms-excel.sheet.macroEnabled.12': ['.xlsm'],
    'image/png': ['.png'],
    'image/jpeg': ['.jpg', '.jpeg'],
    'image/gif': ['.gif'],
    'image/webp': ['.webp'],
    'image/tiff': ['.tif', '.tiff'],
    'text/markdown': ['.md', '.markdown'],
    'text/csv': ['.csv'],
    'text/tab-separated-values': ['.tsv'],
  };
  return (
    allowed[mimeType]?.includes(extension) ??
    (mimeType === 'text/plain' &&
      [
        '.txt',
        '.md',
        '.markdown',
        '.json',
        '.yaml',
        '.yml',
        '.xml',
        '.html',
        '.htm',
        '.css',
        '.scss',
        '.js',
        '.jsx',
        '.ts',
        '.tsx',
        '.py',
        '.java',
        '.go',
        '.rs',
        '.sql',
        '.sh',
      ].includes(extension))
  );
}

@Injectable()
export class KnowledgeUploadController implements OnModuleInit {
  constructor(
    @Optional() @Inject(HttpAdapterHost) private readonly httpAdapterHost: HttpAdapterHost | undefined,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly accessPolicy: KnowledgeAccessPolicyService,
    private readonly addSource: AddKnowledgeSourceUseCase,
    @Optional() private readonly attempts?: KnowledgeUploadAttemptService,
  ) {}

  onModuleInit(): void {
    const fastify = this.httpAdapterHost?.httpAdapter?.getInstance<FastifyInstance>();
    // Headless contexts (e.g. CLI) have no HTTP adapter, and some module-level
    // tests boot Nest without the production Fastify adapter. The upload route
    // is a Fastify-native boundary and is registered by the real app.
    if (!fastify || typeof fastify.hasContentTypeParser !== 'function' || typeof fastify.addContentTypeParser !== 'function') return;
    if (!fastify.hasContentTypeParser('application/octet-stream')) {
      fastify.addContentTypeParser('application/octet-stream', (_request, payload, done) => done(null, payload));
    }
    fastify.post('/api/knowledge/projects/:projectId/labs/:labId/upload', { bodyLimit: MAX_UPLOAD_BYTES }, async (request, reply) => {
      const { projectId, labId } = request.params as { projectId: string; labId: string };
      const { filename } = request.query as { filename?: string };
      const attemptId = request.headers?.['x-lilka-upload-id'];
      if (attemptId !== undefined && (typeof attemptId !== 'string' || !UUID_PATTERN.test(attemptId)))
        return reply.status(400).send({ error: 'Invalid upload attempt identifier' });
      if (attemptId && !this.attempts) return reply.status(503).send({ error: 'Upload retry protection is unavailable' });
      const principal = this.attempts ? await this.attempts.capturePrincipal() : null;
      if (!UUID_PATTERN.test(projectId) || !UUID_PATTERN.test(labId) || !filename)
        return reply.status(400).send({ error: 'Invalid project, lab, or filename' });
      await this.accessPolicy.assertLabInProject(labId as UUID, projectId as UUID);
      const rows = (await this.dataSource.query('SELECT localFolderPath, ownerId FROM project_entity WHERE id = ?', [projectId])) as Array<{
        localFolderPath?: string;
        ownerId?: string | null;
      }>;
      if (!rows[0]?.localFolderPath) return reply.status(409).send({ error: 'The project has no configured local folder' });
      if (principal && (rows[0].ownerId ? rows[0].ownerId !== principal.id : !principal.offline))
        return reply.status(403).send({ error: 'Project ownership is required for managed uploads' });
      const projectRoot = await realpath(rows[0].localFolderPath);
      let uploadDir = projectRoot;
      for (const segment of [HARNESS_DIRECTORY_NAME, DOTAGENTS_LAYOUT.knowledgeDir, 'uploads', labId]) {
        const next = resolve(uploadDir, segment);
        await mkdir(next, { recursive: true });
        uploadDir = await realpath(next);
        if (!uploadDir.startsWith(`${projectRoot}${sep}`)) return reply.status(403).send({ error: 'Managed upload path escapes the project folder' });
      }
      const safeName = sanitizeKnowledgeFilename(filename);
      const finalPath = join(uploadDir, `${Date.now()}-${safeName}`);
      const temporaryPath = join(uploadDir, `${randomUUID()}.partial`);
      let promoted = false;
      try {
        let receivedBytes = 0;
        const hash = createHash('sha256');
        const limiter = new Transform({
          transform(chunk, _encoding, callback) {
            receivedBytes += chunk.length;
            hash.update(chunk);
            callback(receivedBytes > MAX_UPLOAD_BYTES ? new Error('Upload exceeds the configured limit') : null, chunk);
          },
        });
        await pipeline(
          Buffer.isBuffer(request.body) || request.body instanceof Uint8Array ? Readable.from([request.body]) : (request.body as Readable),
          limiter,
          createWriteStream(temporaryPath, { flags: 'wx' }),
        );
        const fileStats = await stat(temporaryPath);
        if (fileStats.size === 0 || fileStats.size > MAX_UPLOAD_BYTES) throw new Error('Upload is empty or exceeds the configured limit');
        const handle = await open(temporaryPath, 'r');
        const header = Buffer.alloc(Math.min(8192, fileStats.size));
        await handle.read(header, 0, header.length, 0);
        await handle.close();
        const extension = extname(safeName).toLowerCase();
        const mimeType = detectKnowledgeMime(header, extension);
        if (!mimeType) throw new Error('Binary content does not match a supported document or image format');
        if (!isKnowledgeMimeCompatible(mimeType, extension)) throw new Error('File extension does not match the detected content type');
        if (attemptId && principal) {
          const { source, replayed } = await this.attempts!.publish({
            attemptId,
            principal,
            projectId: projectId as UUID,
            labId: labId as UUID,
            originalName: filename,
            safeName,
            mimeType,
            size: fileStats.size,
            fileHash: hash.digest('hex'),
            temporaryPath,
            uploadDir,
            assertScope: async () => {
              await this.accessPolicy.assertLabInProject(labId as UUID, projectId as UUID);
              const [current] = await this.dataSource.query('SELECT localFolderPath, ownerId FROM project_entity WHERE id=?', [projectId]);
              if (
                !current?.localFolderPath ||
                (await realpath(current.localFolderPath)) !== projectRoot ||
                (current.ownerId ? current.ownerId !== principal.id : !principal.offline)
              )
                throw new HttpException('Project ownership or upload folder changed. Select the file again.', 403);
            },
          });
          await rm(temporaryPath, { force: true });
          return reply
            .status(replayed ? 200 : 201)
            .send({ sourceId: source.id, name: source.name, mimeType, size: fileStats.size, status: source.status, replayed });
        }
        await rename(temporaryPath, finalPath);
        promoted = true;
        const source = await this.addSource.execute({ labId: labId as UUID, sourceType: KnowledgeSourceType.FILE, name: safeName, uri: finalPath, mimeType });
        return reply.status(201).send({ sourceId: source.id, name: source.name, mimeType, size: fileStats.size, status: source.status });
      } catch (error) {
        await rm(temporaryPath, { force: true });
        if (promoted) await rm(finalPath, { force: true });
        const message = error instanceof Error ? error.message : '';
        const safeMessages = new Set([
          'Upload exceeds the configured limit',
          'Upload is empty or exceeds the configured limit',
          'Binary content does not match a supported document or image format',
          'File extension does not match the detected content type',
        ]);
        return reply
          .status(error instanceof HttpException ? error.getStatus() : 422)
          .send({ error: error instanceof HttpException || safeMessages.has(message) ? message : 'Unable to store this source. Retry the upload.' });
      }
    });
  }
}
