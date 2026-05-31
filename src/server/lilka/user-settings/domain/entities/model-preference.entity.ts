import { Column, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { UserSettingsEntity } from './user-settings.entity';

@Entity()
export class ModelPreferenceEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  purpose!: string;

  @ManyToOne(() => UserSettingsEntity, { onDelete: 'CASCADE' })
  userSettings!: UserSettingsEntity;

  @ManyToOne(() => ModelEntity, { nullable: true, onDelete: 'SET NULL' })
  model?: ModelEntity | null;
}
