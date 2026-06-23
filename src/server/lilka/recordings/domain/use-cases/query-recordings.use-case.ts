import { Injectable } from '@nestjs/common';
import { RecordingEntity } from '../entities/recording.entity';
import { RecordingRepository } from '../repositories/recording.repository';

@Injectable()
export class QueryRecordingsUseCase {
  constructor(private readonly recordingRepository: RecordingRepository) {}

  async execute(projectId: string): Promise<RecordingEntity[]> {
    return this.recordingRepository.findByProjectId(projectId);
  }
}
