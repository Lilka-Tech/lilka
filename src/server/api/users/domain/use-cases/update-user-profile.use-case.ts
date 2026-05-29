import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UpdateProfileInput } from '../../inbound/dtos/user.dto';
import type { UserEntity } from '../entities/user.entity';
import { UserRepository } from '../repositories/user.repository';

@Injectable()
export class UpdateUserProfileUseCase {
  constructor(
    @InjectPinoLogger(UpdateUserProfileUseCase.name)
    private readonly logger: PinoLogger,
    private readonly userRepository: UserRepository,
  ) {}

  async execute(externalIdentity: string, data: UpdateProfileInput): Promise<UserEntity> {
    this.logger.info(`Updating profile for ${externalIdentity}`);
    const user = await this.userRepository.findByExternalIdentity(externalIdentity);
    if (!user) throw new NotFoundException('User not found');
    if (data.displayName !== undefined) user.displayName = data.displayName;
    if (data.bio !== undefined) user.bio = data.bio;
    if (data.avatarUrl !== undefined) user.avatarUrl = data.avatarUrl;
    const saved = await this.userRepository.save(user);
    this.logger.info(`Profile updated for user id=${saved.id}`);
    return saved;
  }
}
