import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { QueryFailedError } from 'typeorm';
import type { UserEntity } from '../entities/user.entity';
import { UserRepository } from '../repositories/user.repository';

@Injectable()
export class GetOrCreateUserUseCase {
  constructor(
    @InjectPinoLogger(GetOrCreateUserUseCase.name)
    private readonly logger: PinoLogger,
    private readonly userRepository: UserRepository,
  ) {}

  async execute(externalIdentity: string, displayName: string, email: string, avatarUrl: string | null): Promise<UserEntity> {
    this.logger.info(`Getting or creating user for ${externalIdentity}`);
    const existing = await this.userRepository.findByExternalIdentity(externalIdentity);
    if (existing) return existing;

    try {
      const user = this.userRepository.create({ externalIdentity, displayName, email, avatarUrl, bio: null });
      const saved = await this.userRepository.save(user);
      this.logger.info(`User created id=${saved.id}`);
      return saved;
    } catch (err) {
      if (err instanceof QueryFailedError) {
        this.logger.warn(`Concurrent insert for ${externalIdentity}, re-fetching`);
        const retry = await this.userRepository.findByExternalIdentity(externalIdentity);
        if (retry) return retry;
      }
      throw err;
    }
  }
}
