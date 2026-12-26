import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

@Entity()
export class UsageOpenRouterModelEntity {
  @PrimaryColumn({ type: 'varchar' })
  modelId!: string;

  @Column({ type: 'varchar', nullable: true })
  name?: string | null;

  @Column({ type: 'int', nullable: true })
  contextLength?: number | null;

  @Column({ type: 'real' })
  promptPrice!: number;

  @Column({ type: 'real' })
  completionPrice!: number;

  @Column({ type: 'real', nullable: true })
  cacheReadPrice?: number | null;

  @Column({ type: 'real', nullable: true })
  cacheWritePrice?: number | null;

  @Column({ type: 'real', nullable: true })
  cacheWrite1hPrice?: number | null;

  @Column({ type: 'real', nullable: true })
  reasoningPrice?: number | null;

  @Column({ type: 'text', nullable: true })
  overridesJson?: string | null;

  @Column({ type: 'boolean', default: false })
  isFree!: boolean;

  @Column({ type: 'integer' })
  fetchedAtMs!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
