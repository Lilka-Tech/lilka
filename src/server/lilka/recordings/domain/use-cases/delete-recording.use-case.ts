import { rm } from 'node:fs/promises';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { RecordingEntity } from '../entities/recording.entity';
import { RecordingRepository } from '../repositories/recording.repository';
import { removeRecordingFileAtomically } from '../services/recording-storage';

@Injectable()
export class DeleteRecordingUseCase {
  constructor(private readonly recordingRepository: RecordingRepository) {}

  async execute(id: string, projectId?: string): Promise<RecordingEntity> {
    const recording = await this.recordingRepository.findById(id);
    if (!recording) throw new NotFoundException(`Recording ${id} not found`);
    if (projectId !== undefined && recording.projectId !== projectId) throw new ForbiddenException('A gravação pertence a outro projeto.');
    await removeRecordingFileAtomically(recording.projectId, recording.filename, () => this.recordingRepository.deleteById(id));
    if (recording.bundleDir) {
      await rm(recording.bundleDir, { recursive: true, force: true }).catch(() => undefined);
    }

    return recording;
  }
}
