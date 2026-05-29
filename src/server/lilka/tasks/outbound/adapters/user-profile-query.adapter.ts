import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { UserProfileEntity } from '@/server/lilka/user-profile/domain/entities/user-profile.entity';
import { UserProfileQueryContract } from '../../domain/contracts/user-profile-query.contract';

@Injectable()
export class UserProfileQueryAdapter implements UserProfileQueryContract {
  constructor(
    @InjectPinoLogger(UserProfileQueryAdapter.name)
    private readonly logger: PinoLogger,
    @InjectRepository(UserProfileEntity)
    private readonly userProfileRepository: Repository<UserProfileEntity>,
  ) {}

  async findCurrentProfileId(): Promise<string | null> {
    this.logger.info('input=');
    const profile = await this.userProfileRepository.findOne({ where: {} });
    this.logger.info(`completed id=${profile?.id ?? 'null'}`);
    return profile?.id ?? null;
  }
}
