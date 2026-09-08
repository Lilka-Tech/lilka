import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { FireEventTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-event-trigger.use-case';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import type { CreateRecordingInput } from '../dtos/create-recording.input';
import type { RecordingEntity } from '../entities/recording.entity';
import { RecordingRepository } from '../repositories/recording.repository';
import { assertRecordingPath, removeRecordingFileAtomically } from '../services/recording-storage';

@Injectable()
export class CreateRecordingUseCase {
  constructor(
    private readonly recordingRepository: RecordingRepository,
    private readonly projectRepository: ProjectRepository,
    @Optional() private readonly fireEventTrigger?: FireEventTriggerUseCase,
  ) {}

  async execute(initialInput: CreateRecordingInput): Promise<RecordingEntity> {
    let input: CreateRecordingInput = initialInput;

    input = { ...input, name: input.name.trim() };
    const dir = await this.validateInput(input.projectId, input.name, input.durationMs);
    await fs.mkdir(dir, { recursive: true });

    const filename = `${randomUUID()}.webm`;
    const buffer = Buffer.from(input.data, 'base64');
    const filePath = path.join(dir, filename);
    const recording = await this.persistFile(
      filePath,
      () => fs.writeFile(filePath, buffer, { flag: 'wx' }),
      () =>
        this.recordingRepository.create({
          projectId: input.projectId,
          name: input.name,
          filename,
          durationMs: input.durationMs,
          fileSize: buffer.length,
          sources: input.sources ?? null,
        }),
    );

    this.fireRecordingTrigger(recording, filePath);
    await this.cleanupExpiredRecordings(input.projectId);

    return recording;
  }

  async executeWithStream(
    projectId: string,
    initialName: string,
    durationMs: number,
    sources: { type: string; label: string }[] | null,
    stream: Readable,
  ): Promise<RecordingEntity> {
    let name: string = initialName;

    name = name.trim();
    const dir = await this.validateInput(projectId, name, durationMs);
    await fs.mkdir(dir, { recursive: true });

    const filename = `${randomUUID()}.webm`;
    const filePath = path.join(dir, filename);

    const recording = await this.persistFile(
      filePath,
      async () => {
        const writeStream = createWriteStream(filePath, { flags: 'wx' });
        await pipeline(stream, writeStream);
      },
      async () => {
        const stat = await fs.stat(filePath);
        return this.recordingRepository.create({
          projectId,
          name,
          filename,
          durationMs,
          fileSize: stat.size,
          sources: sources ?? null,
        });
      },
    );

    this.fireRecordingTrigger(recording, filePath);
    await this.cleanupExpiredRecordings(projectId);

    return recording;
  }

  private async validateInput(projectId: string, name: string, durationMs: number): Promise<string> {
    const directory = await assertRecordingPath(projectId);
    if (!name || name.length > 255) throw new BadRequestException('O nome da gravação deve conter entre 1 e 255 caracteres.');
    if (!Number.isSafeInteger(durationMs) || durationMs <= 0) throw new BadRequestException('A duração da gravação deve ser positiva.');
    if (!(await this.projectRepository.findById(projectId))) throw new NotFoundException('Projeto da gravação não encontrado.');
    return directory;
  }

  private async persistFile<T>(filePath: string, write: () => Promise<unknown>, persist: () => Promise<T>): Promise<T> {
    try {
      await write();
      return await persist();
    } catch (error) {
      // An exclusive-create collision belongs to an existing file, never us.
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        try {
          await fs.unlink(filePath);
        } catch (cleanupError) {
          if ((cleanupError as NodeJS.ErrnoException).code !== 'ENOENT')
            throw new AggregateError([error, cleanupError], `Falha na criação; arquivo pendente de recuperação: ${filePath}`);
        }
      }
      throw error;
    }
  }

  private async cleanupExpiredRecordings(projectId: string): Promise<void> {
    if (!this.projectRepository) return;
    try {
      const project = await this.projectRepository.findById(projectId);
      if (!project || !project.recordingsTtlDays || project.recordingsTtlDays <= 0) {
        return;
      }

      const cutoff = new Date(Date.now() - project.recordingsTtlDays * 24 * 60 * 60 * 1000);
      const recordings = await this.recordingRepository.findByProjectId(projectId);

      for (const rec of recordings) {
        if (rec.createdAt < cutoff) {
          await removeRecordingFileAtomically(projectId, rec.filename, () => this.recordingRepository.deleteById(rec.id));
        }
      }
    } catch (error) {
      console.warn(`Limpeza por retenção pendente no projeto ${projectId}: ${String(error)}`);
    }
  }

  private fireRecordingTrigger(recording: RecordingEntity, filePath: string): void {
    if (!this.fireEventTrigger) return;
    const sources = recording.sources?.map((source) => source.label).join(', ') || 'sem fontes registradas';
    const seconds = Math.round(recording.durationMs / 1000);
    const context = [
      `Uma nova gravação de tela foi finalizada no projeto ${recording.projectId}.`,
      `Nome: ${recording.name}`,
      `Duração: ${seconds}s`,
      `Fontes: ${sources}`,
      `Arquivo da gravação: ${filePath}`,
      'Analise a gravação anexada usando suas ferramentas de leitura de arquivos.',
    ].join('\n');
    void this.fireEventTrigger
      .execute({
        type: TriggerType.RECORDING_COMPLETE,
        projectId: recording.projectId,
        context,
        source: { recordingId: recording.id, filePath },
      })
      .catch(() => {});
  }
}
