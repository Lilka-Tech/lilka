import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { FireEventTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-event-trigger.use-case';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import type { CreateRecordingInputType } from '../../inbound/dtos/recording.dto';
import type { RecordingEntity } from '../entities/recording.entity';
import { RecordingRepository } from '../repositories/recording.repository';

@Injectable()
export class CreateRecordingUseCase {
  constructor(
    private readonly recordingRepository: RecordingRepository,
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

    return recording;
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
    // Fire-and-forget: a recording must persist even if no trigger is configured.
    void this.fireEventTrigger.execute(TriggerType.RECORDING_COMPLETE, context).catch(() => {});
  }
}
