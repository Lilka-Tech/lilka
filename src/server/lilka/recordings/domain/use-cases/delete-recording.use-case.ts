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
    return recording;
  }
}
