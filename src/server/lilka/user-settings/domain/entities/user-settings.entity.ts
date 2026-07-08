import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class UserSettingsEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'float', default: 0.7 })
  defaultTemperature!: number;

  @Column({ type: 'float', nullable: true })
  defaultTopP?: number;

  @Column({ type: 'float', nullable: true })
  defaultPresencePenalty?: number;

  @Column({ type: 'float', nullable: true })
  defaultFrequencyPenalty?: number;

  @Column({ default: 120000 })
  defaultTimeout!: number;

  @Column({ type: 'datetime', nullable: true })
  lastModelsSyncAt?: Date | null;

  @Column({ type: 'int', nullable: true })
  lastModelsSyncedCount?: number | null;

  @Column({ type: 'int', nullable: true })
  lastModelsSyncFailedCount?: number | null;
}
