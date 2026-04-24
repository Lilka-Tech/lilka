import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { GetOrCreateUserProfileUseCase } from '@/server/lilka/user-profile/domain/use-cases/get-or-create-user-profile.use-case';
import { ScoutCursorRepository } from '../repositories/scout-cursor.repository';
import { ScoutJobRepository } from '../repositories/scout-job.repository';

@Injectable()
export class MarkPathSeenUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly cursorRepo: ScoutCursorRepository,
    private readonly jobRepo: ScoutJobRepository,
    private readonly getOrCreateUserProfile: GetOrCreateUserProfileUseCase,
  ) {}

  async execute(path: string): Promise<{ path: string; lastSeenAt: Date }> {
    this.logger.info(`input=${path}`);
    const profile = await this.getOrCreateUserProfile.execute();
    const cursor = await this.cursorRepo.upsert(path, new Date(), profile.id);
    await this.jobRepo.enqueue(path, profile.id, 100);
    this.logger.info('completed');
    return { path: cursor.path, lastSeenAt: cursor.lastSeenAt };
  }
}
