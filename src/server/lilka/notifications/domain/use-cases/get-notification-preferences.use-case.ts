import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NotificationPreferencesEntity } from '../entities/notification-preferences.entity';

@Injectable()
export class GetNotificationPreferencesUseCase {
  constructor(
    @InjectRepository(NotificationPreferencesEntity)
    private readonly repo: Repository<NotificationPreferencesEntity>,
  ) {}

  async execute(): Promise<NotificationPreferencesEntity> {
    const existing = await this.repo.findOne({ where: {} });
    if (existing) return existing;
    return this.repo.save(this.repo.create({}));
  }
}
