import { Column, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import type { GenerationConfigFields } from '@/server/common/embeds/generation-config.embed';
import { ModelPreferenceEntity } from './model-preference.entity';

/**
 * User settings entity. Generation config fields use 'default' prefix
 * to distinguish from agent-level overrides.
 * Implements GenerationConfigFields (mapped via defaultXxx column names).
 */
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
