import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('marketplace_user_entity')
export class UserEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'auth0Id', unique: true })
  externalIdentity!: string;

  @Column()
  displayName!: string;

  @Column()
  email!: string;

  @Column({ nullable: true })
  avatarUrl!: string | null;

  @Column({ type: 'text', nullable: true })
  bio!: string | null;

  @Column({ type: 'float', default: 0.7 })
  defaultTemperature!: number;

  @Column({ type: 'float', nullable: true })
  defaultTopP!: number | null;

  @Column({ type: 'float', nullable: true })
  defaultPresencePenalty!: number | null;

  @Column({ type: 'float', nullable: true })
  defaultFrequencyPenalty!: number | null;

  @Column({ default: 120000 })
  defaultTimeout!: number;

  @Column({ type: 'simple-json', nullable: true })
  preferences!: Record<string, unknown> | null;

  @Column({ default: 0 })
  preferencesRevision!: number;

  @Column({ type: 'simple-json', nullable: true })
  memorySnapshot!: Record<string, unknown> | null;

  @Column({ default: 0 })
  memoryRevision!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
