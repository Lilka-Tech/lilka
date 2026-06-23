import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import type { CreateRecordingInputType } from '../../inbound/dtos/recording.dto';
import type { RecordingEntity } from '../entities/recording.entity';
import { RecordingRepository } from '../repositories/recording.repository';

@Injectable()
export class CreateRecordingUseCase {
  constructor(private readonly recordingRepository: RecordingRepository) {}

  async execute(input: CreateRecordingInputType): Promise<RecordingEntity> {
    const dir = path.join(os.homedir(), '.lilka', 'recordings', input.projectId);
    await fs.mkdir(dir, { recursive: true });

    const filename = `${randomUUID()}.webm`;
    const buffer = Buffer.from(input.data, 'base64');
    await fs.writeFile(path.join(dir, filename), buffer);

    return this.recordingRepository.create({
      projectId: input.projectId,
      name: input.name,
      filename,
      durationMs: input.durationMs,
      fileSize: buffer.length,
      sources: input.sources ?? null,
    });
  }
}
