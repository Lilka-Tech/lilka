import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class UserSettingsEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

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

  @Column({ default: 120000 })
  defaultTimeout!: number;
}
