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

  @Column({ type: 'varchar', default: 'auto' })
  toolExecutionMode!: string;

  @Column({ default: true })
  enableStreaming!: boolean;

  @Column({ type: 'float', default: 0.7 })
  defaultTemperature!: number;

  @Column({ nullable: true })
  defaultMaxTokens!: number | null;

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

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
