import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NotificationPreferencesEntity } from '../entities/notification-preferences.entity';
import { GetNotificationPreferencesUseCase } from './get-notification-preferences.use-case';

@Injectable()
export class UpdateNotificationPreferencesUseCase {
  constructor(
    @InjectRepository(NotificationPreferencesEntity)
    private readonly repo: Repository<NotificationPreferencesEntity>,
    private readonly getPreferences: GetNotificationPreferencesUseCase,
  ) {}

  async execute(
    data: Partial<Pick<NotificationPreferencesEntity, 'taskCompleted' | 'taskFailed' | 'boardTaskAwaiting' | 'improvementProposal' | 'triggerFailed'>>,
  ): Promise<NotificationPreferencesEntity> {
    const prefs = await this.getPreferences.execute();
    await this.repo.update(prefs.id, data);
    return { ...prefs, ...data };
  }
}
