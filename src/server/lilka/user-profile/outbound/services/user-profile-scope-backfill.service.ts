import type { OnModuleInit } from '@nestjs/common';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AttachmentEntity } from '@/server/lilka/attachments/domain/entities/attachment.entity';
import { ScoutCursorEntity } from '@/server/lilka/cowork/domain/entities/scout-cursor.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { GetOrCreateUserProfileUseCase } from '../../domain/use-cases/get-or-create-user-profile.use-case';

@Injectable()
export class UserProfileScopeBackfillService implements OnModuleInit {
  constructor(
    private readonly dataSource: DataSource,
    private readonly getOrCreateUserProfile: GetOrCreateUserProfileUseCase,
  ) {}

  async onModuleInit(): Promise<void> {
    const profile = await this.getOrCreateUserProfile.execute();
    await this.backfill(TaskEntity, profile.id);
    await this.backfill(AttachmentEntity, profile.id);
    await this.backfill(ScoutCursorEntity, profile.id);
  }

  private async backfill(entity: typeof TaskEntity | typeof AttachmentEntity | typeof ScoutCursorEntity, userProfileId: string): Promise<void> {
    if (!this.dataSource.hasMetadata(entity)) return;
    await this.dataSource.getRepository(entity).createQueryBuilder().update(entity).set({ userProfileId }).where('userProfileId IS NULL').execute();
  }
}
