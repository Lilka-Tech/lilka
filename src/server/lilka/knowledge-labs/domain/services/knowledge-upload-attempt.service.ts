import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { ConflictException, GoneException, Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { KnowledgeSourceStatus } from '@/server/shared/enums/knowledge-labs/knowledge-source-status.enum';
import { KnowledgeSourceType } from '@/server/shared/enums/knowledge-labs/knowledge-source-type.enum';
import { resolvePrivateMemoryPrincipal } from '@/server/shared/helpers/private-memory-principal.helper';
import { runSerializedTransaction, serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeSourceEntity } from '../entities/knowledge-source.entity';
import { AddKnowledgeSourceUseCase } from '../use-cases/add-knowledge-source.use-case';

type UploadPrincipal = { id: string; offline: boolean };
type Attempt = { fingerprint: string; filePath: string; sourceId: string | null };

/** Durable retry identity. Content is staged before taking the SQLite writer lock. */
@Injectable()
export class KnowledgeUploadAttemptService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly settings: GetOrCreateDefaultUserSettingsUseCase,
    private readonly sources: AddKnowledgeSourceUseCase,
  ) {}

  async capturePrincipal(): Promise<UploadPrincipal> {
    const settings = await this.settings.execute();
    return { id: resolvePrivateMemoryPrincipal(settings), offline: !settings.activeAccountId };
  }

  async publish(input: {
    attemptId: string;
    principal: UploadPrincipal;
    labId: UUID;
    projectId: UUID;
    originalName: string;
    safeName: string;
    mimeType: string;
    size: number;
    fileHash: string;
    temporaryPath: string;
    uploadDir: string;
    assertScope: () => Promise<void>;
  }): Promise<{ source: KnowledgeSourceEntity; replayed: boolean }> {
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([input.originalName, input.mimeType, input.size, input.fileHash]))
      .digest('hex');
    const assertAuthority = async () => {
      if ((await this.capturePrincipal()).id !== input.principal.id) throw new UnauthorizedException('Upload account changed. Select the file again.');
      await input.assertScope();
    };
    return serializeDataSourceWrite(this.db, async () => {
      await assertAuthority();
      // Reserve the fingerprint durably before publication. Failed writes and a
      // process crash still bind this attempt to exactly these bytes/name.
      const attempt = await runSerializedTransaction(this.db, async (manager) => {
        await manager.query(`CREATE TABLE IF NOT EXISTS knowledge_upload_attempt (
          principalId TEXT NOT NULL,labId TEXT NOT NULL,attemptId TEXT NOT NULL,
          fingerprint TEXT NOT NULL,filePath TEXT NOT NULL,sourceId TEXT,
          PRIMARY KEY(principalId,labId,attemptId))`);
        const [existing] = (await manager.query(
          'SELECT fingerprint,filePath,sourceId FROM knowledge_upload_attempt WHERE principalId=? AND labId=? AND attemptId=?',
          [input.principal.id, input.labId, input.attemptId],
        )) as Attempt[];
        if (existing) {
          if (existing.fingerprint !== fingerprint) throw new ConflictException('This upload attempt belongs to a different file. Select the file again.');
          if (dirname(existing.filePath) !== input.uploadDir) throw new ConflictException('The project upload folder changed. Select the file again.');
          return existing;
        }
        const fresh: Attempt = { fingerprint, filePath: join(input.uploadDir, `${randomUUID()}-${input.safeName}`), sourceId: null };
        await manager.query('INSERT INTO knowledge_upload_attempt(principalId,labId,attemptId,fingerprint,filePath) VALUES(?,?,?,?,?)', [
          input.principal.id,
          input.labId,
          input.attemptId,
          fingerprint,
          fresh.filePath,
        ]);
        return fresh;
      });
      try {
        return await runSerializedTransaction(this.db, async (manager) => {
          // Acquire the DB write lock before filesystem publication: this also
          // serializes another process retrying the same pending reservation.
          await manager.query('UPDATE knowledge_upload_attempt SET fingerprint=fingerprint WHERE principalId=? AND labId=? AND attemptId=?', [
            input.principal.id,
            input.labId,
            input.attemptId,
          ]);
          await assertAuthority();
          const [latest] = (await manager.query('SELECT sourceId FROM knowledge_upload_attempt WHERE principalId=? AND labId=? AND attemptId=?', [
            input.principal.id,
            input.labId,
            input.attemptId,
          ])) as Attempt[];
          if (latest?.sourceId) {
            const source = await manager.getRepository(KnowledgeSourceEntity).findOneBy({ id: latest.sourceId as UUID, labId: input.labId });
            if (!source || source.status === KnowledgeSourceStatus.DISABLED)
              throw new GoneException('The previous upload was removed. Select the file again to create a new source.');
            return { source, replayed: true };
          }
          // A pending reservation may have survived a crash after rename. Only
          // reuse that regular file when its exact bytes still match the request.
          const existing = await lstat(attempt.filePath).catch((error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') return null;
            throw error;
          });
          if (existing) {
            if (!existing.isFile() || existing.isSymbolicLink() || existing.size !== input.size)
              throw new ConflictException('The pending upload file changed. Select the file again.');
            const handle = await open(attempt.filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
            try {
              if (
                createHash('sha256')
                  .update(await handle.readFile())
                  .digest('hex') !== input.fileHash
              )
                throw new ConflictException('The pending upload file changed. Select the file again.');
            } finally {
              await handle.close();
            }
          } else {
            await rename(input.temporaryPath, attempt.filePath);
          }
          const source = await this.sources.execute({
            labId: input.labId,
            sourceType: KnowledgeSourceType.FILE,
            name: input.safeName,
            uri: attempt.filePath,
            mimeType: input.mimeType,
          });
          await assertAuthority();
          await manager.query('UPDATE knowledge_upload_attempt SET sourceId=? WHERE principalId=? AND labId=? AND attemptId=?', [
            source.id,
            input.principal.id,
            input.labId,
            input.attemptId,
          ]);
          return { source, replayed: false };
        });
      } catch (error) {
        // Retain the fingerprint-bound pending file for retry/crash recovery.
        // Unlinking after rollback could delete a file concurrently published
        // by another connection after the writer lock was released.
        throw error;
      }
    });
  }
}
