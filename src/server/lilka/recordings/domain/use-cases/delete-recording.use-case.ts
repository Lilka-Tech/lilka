import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable, NotFoundException } from '@nestjs/common';
import { RecordingEntity } from '../entities/recording.entity';
import { RecordingRepository } from '../repositories/recording.repository';

@Injectable()
export class DeleteRecordingUseCase {
  constructor(private readonly recordingRepository: RecordingRepository) {}

  async execute(id: string): Promise<RecordingEntity> {
    const recording = await this.recordingRepository.findById(id);
    if (!recording) throw new NotFoundException(`Recording ${id} not found`);
    await this.recordingRepository.deleteById(id);

    const filePath = path.join(os.homedir(), '.lilka', 'recordings', recording.projectId, recording.filename);
    await fs.unlink(filePath).catch(() => {});

    return recording;
  }
}
