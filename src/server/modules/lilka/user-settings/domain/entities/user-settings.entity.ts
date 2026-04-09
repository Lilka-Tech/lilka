import { Column, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { ModelPreferenceEntity } from './model-preference.entity';

@Entity()
export class UserSettingsEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @OneToMany(
    () => ModelPreferenceEntity,
    (pref) => pref.userSettings,
    {
      cascade: true,
    },
  )
  modelPreferences!: ModelPreferenceEntity[];

  @Column({ default: 'auto' })
  toolExecutionMode!: 'auto' | 'manual';

  @Column({ default: true })
  enableStreaming!: boolean;

  @Column({ type: 'float', default: 0.7 })
  defaultTemperature!: number;

  @Column({ nullable: true })
  defaultMaxTokens?: number;

  @Column({ type: 'float', nullable: true })
  defaultTopP?: number;

  @Column({ type: 'float', nullable: true })
  defaultPresencePenalty?: number;

  @Column({ type: 'float', nullable: true })
  defaultFrequencyPenalty?: number;

  @Column({ default: 600000 })
  defaultTimeout!: number;
}
