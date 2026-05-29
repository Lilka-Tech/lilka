import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UpdatePreferencesInput } from '../../inbound/dtos/user.dto';
import type { UserEntity } from '../entities/user.entity';
import { UserRepository } from '../repositories/user.repository';

@Injectable()
export class UpdateUserPreferencesUseCase {
  constructor(
    @InjectPinoLogger(UpdateUserPreferencesUseCase.name)
    private readonly logger: PinoLogger,
    private readonly userRepository: UserRepository,
  ) {}

  async execute(externalIdentity: string, data: UpdatePreferencesInput): Promise<UserEntity> {
    this.logger.info(`Updating preferences for ${externalIdentity}`);
    const user = await this.userRepository.findByExternalIdentity(externalIdentity);
    if (!user) throw new NotFoundException('User not found');
    if (data.toolExecutionMode !== undefined) user.toolExecutionMode = data.toolExecutionMode;
    if (data.enableStreaming !== undefined) user.enableStreaming = data.enableStreaming;
    if (data.defaultTemperature !== undefined) user.defaultTemperature = data.defaultTemperature;
    if (data.defaultMaxTokens !== undefined) user.defaultMaxTokens = data.defaultMaxTokens ?? null;
    if (data.defaultTopP !== undefined) user.defaultTopP = data.defaultTopP ?? null;
    if (data.defaultPresencePenalty !== undefined) user.defaultPresencePenalty = data.defaultPresencePenalty ?? null;
    if (data.defaultFrequencyPenalty !== undefined) user.defaultFrequencyPenalty = data.defaultFrequencyPenalty ?? null;
    if (data.defaultTimeout !== undefined) user.defaultTimeout = data.defaultTimeout;
    if (data.preferences !== undefined) user.preferences = data.preferences ?? null;
    const saved = await this.userRepository.save(user);
    this.logger.info(`Preferences updated for user id=${saved.id}`);
    return saved;
  }
}
