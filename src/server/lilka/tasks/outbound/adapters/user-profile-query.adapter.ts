import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { UserProfileQueryContract } from '../../domain/contracts/user-profile-query.contract';

@Injectable()
export class UserProfileQueryAdapter implements UserProfileQueryContract {
  constructor(
    @InjectPinoLogger(UserProfileQueryAdapter.name)
    private readonly logger: PinoLogger,
    @InjectRepository(UserSettingsEntity)
    private readonly userSettingsRepository: Repository<UserSettingsEntity>,
  ) {}

  async findCurrentProfileId(): Promise<string | null> {
    this.logger.debug('input=');
    const settings = await this.userSettingsRepository.findOne({ where: {} });
    this.logger.debug(`completed id=${settings?.id ?? 'null'}`);
    return settings?.id ?? null;
  }
}
