import { Column, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { ModelEntity } from '@/server/modules/lilka/models/domain/entities/model.entity';
import { UserSettingsEntity } from './user-settings.entity';

@Entity()
export class ModelPreferenceEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  purpose!: string;

  @ManyToOne(
    () => UserSettingsEntity,
    (settings) => settings.modelPreferences,
    {
      onDelete: 'CASCADE',
    },
  )
  userSettings!: UserSettingsEntity;

  @ManyToOne(() => ModelEntity, { nullable: true })
  model?: ModelEntity | null;
}
