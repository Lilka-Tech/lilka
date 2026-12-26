import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type HandoffPlaybookSource = 'builtin' | 'learned' | 'user';

@Entity('handoff_playbook_entity')
export class HandoffPlaybookEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 200 })
  bundleId!: string;

  @Column({ type: 'varchar', length: 160 })
  appName!: string;

  @Column({ type: 'varchar', length: 200 })
  intentTitle!: string;

  @Column({ type: 'text', default: '[]' })
  keywordsJson!: string;

  @Column({ type: 'text', default: '[]' })
  stepsJson!: string;

  @Column({ type: 'varchar', length: 24, default: 'user' })
  source!: HandoffPlaybookSource;

  @Column({ type: 'int', default: 0 })
  successCount!: number;

  @Column({ type: 'datetime', nullable: true })
  lastUsedAt?: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
