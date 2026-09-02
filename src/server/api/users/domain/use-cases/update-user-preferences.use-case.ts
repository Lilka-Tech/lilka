import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UpdateUserPreferencesCommand } from '../dtos/user.commands';
import type { UserEntity } from '../entities/user.entity';
import { UserRepository } from '../repositories/user.repository';

@Injectable()
export class UpdateUserPreferencesUseCase {
  constructor(
    @InjectPinoLogger(UpdateUserPreferencesUseCase.name)
    private readonly logger: PinoLogger,
    private readonly userRepository: UserRepository,
  ) {}

  async execute(externalIdentity: string, data: UpdateUserPreferencesCommand): Promise<UserEntity> {
    this.logger.info(`Updating preferences for ${externalIdentity}`);
    const user = await this.userRepository.findByExternalIdentity(externalIdentity);
    if (!user) throw new NotFoundException('User not found');
    if (data.expectedRevision !== undefined && (user.preferencesRevision ?? 0) !== data.expectedRevision) {
      throw new ConflictException('User preferences revision changed; pull before pushing');
    }
    if (data.defaultTemperature !== undefined) user.defaultTemperature = data.defaultTemperature;
    if (data.defaultTopP !== undefined) user.defaultTopP = data.defaultTopP ?? null;
    if (data.defaultPresencePenalty !== undefined) user.defaultPresencePenalty = data.defaultPresencePenalty ?? null;
    if (data.defaultFrequencyPenalty !== undefined) user.defaultFrequencyPenalty = data.defaultFrequencyPenalty ?? null;
    if (data.defaultTimeout !== undefined) user.defaultTimeout = data.defaultTimeout;
    if (data.preferences !== undefined) user.preferences = data.preferences ?? null;
    user.preferencesRevision = (user.preferencesRevision ?? 0) + 1;
    const saved = await this.userRepository.save(user);
    this.logger.info(`Preferences updated for user id=${saved.id}`);
    return saved;
  }
}
