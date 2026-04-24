import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { CoworkUserProfileContract } from '../contracts/cowork-user-profile.contract';
import { ScoutCursorRepository } from '../repositories/scout-cursor.repository';
import { ScoutJobRepository } from '../repositories/scout-job.repository';

@Injectable()
export class MarkPathSeenUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly cursorRepo: ScoutCursorRepository,
    private readonly jobRepo: ScoutJobRepository,
    private readonly userProfile: CoworkUserProfileContract,
  ) {}

  async execute(path: string): Promise<{ path: string; lastSeenAt: Date }> {
    this.logger.info(`input=${path}`);
    const userProfileId = await this.userProfile.getCurrentUserProfileId();
    const cursor = await this.cursorRepo.upsert(path, new Date(), userProfileId);
    await this.jobRepo.enqueue(path, userProfileId, 100);
    this.logger.info('completed');
    return { path: cursor.path, lastSeenAt: cursor.lastSeenAt };
  }
}
