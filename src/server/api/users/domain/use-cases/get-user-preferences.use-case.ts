import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UserEntity } from '../entities/user.entity';
import { UserRepository } from '../repositories/user.repository';

@Injectable()
export class GetUserPreferencesUseCase {
  constructor(
    @InjectPinoLogger(GetUserPreferencesUseCase.name)
    private readonly logger: PinoLogger,
    private readonly userRepository: UserRepository,
  ) {}

  async execute(externalIdentity: string): Promise<UserEntity> {
    this.logger.info(`Getting preferences for ${externalIdentity}`);
    const user = await this.userRepository.findByExternalIdentity(externalIdentity);
    if (!user) throw new NotFoundException('User not found');
    this.logger.info(`Preferences found for user id=${user.id}`);
    return user;
  }
}
