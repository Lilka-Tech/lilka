import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Injectable, Optional } from '@nestjs/common';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { FireEventTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-event-trigger.use-case';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import type { CreateRecordingInputType } from '../../inbound/dtos/recording.dto';
import type { RecordingEntity } from '../entities/recording.entity';
import { RecordingRepository } from '../repositories/recording.repository';

@Injectable()
export class CreateRecordingUseCase {
  constructor(
    private readonly recordingRepository: RecordingRepository,
    @Optional() private readonly projectRepository?: ProjectRepository,
    @Optional() private readonly fireEventTrigger?: FireEventTriggerUseCase,
  ) {}

  async execute(input: CreateRecordingInputType): Promise<RecordingEntity> {
    const dir = path.join(os.homedir(), '.lilka', 'recordings', input.projectId);
    await fs.mkdir(dir, { recursive: true });

    const filename = `${randomUUID()}.webm`;
    const buffer = Buffer.from(input.data, 'base64');
    const filePath = path.join(dir, filename);
    await fs.writeFile(filePath, buffer);

    const recording = await this.recordingRepository.create({
      projectId: input.projectId,
      name: input.name,
      filename,
      durationMs: input.durationMs,
      fileSize: buffer.length,
      sources: input.sources ?? null,
    });

    this.fireRecordingTrigger(recording, filePath);
    await this.cleanupExpiredRecordings(input.projectId);

    return recording;
  }

  async executeWithStream(
    projectId: string,
    name: string,
    durationMs: number,
    sources: { type: string; label: string }[] | null,
    stream: Readable,
  ): Promise<RecordingEntity> {
    const dir = path.join(os.homedir(), '.lilka', 'recordings', projectId);
    await fs.mkdir(dir, { recursive: true });

    const filename = `${randomUUID()}.webm`;
    const filePath = path.join(dir, filename);

    const writeStream = createWriteStream(filePath);
    await pipeline(stream, writeStream);

    const stat = await fs.stat(filePath);

    const recording = await this.recordingRepository.create({
      projectId,
      name,
      filename,
      durationMs,
      fileSize: stat.size,
      sources: sources ?? null,
    });

    this.fireRecordingTrigger(recording, filePath);
    await this.cleanupExpiredRecordings(projectId);

    return recording;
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
          await this.recordingRepository.deleteById(rec.id);
          const filePath = path.join(os.homedir(), '.lilka', 'recordings', projectId, rec.filename);
          await fs.unlink(filePath).catch(() => {});
        }
      }
    } catch {
      // Ignore cleanup errors so recording creation doesn't fail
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
    void this.fireEventTrigger.execute({ type: TriggerType.RECORDING_COMPLETE, projectId: recording.projectId, context }).catch(() => {});
  }
}
