import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

@Entity()
export class UsageModelAliasEntity {
  @PrimaryColumn({ type: 'varchar' })
  pattern!: string;

  @Column({ type: 'varchar' })
  targetModelId!: string;

  @Column({ type: 'varchar', nullable: true })
  note?: string | null;

  @Column({ type: 'boolean', default: false })
  isDefault!: boolean;

  @Column({ type: 'integer' })
  updatedAtMs!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
