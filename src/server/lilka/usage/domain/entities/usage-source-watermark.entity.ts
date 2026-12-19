import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

@Entity()
export class UsageSourceWatermarkEntity {
  @PrimaryColumn({ type: 'varchar' })
  source!: string;

  @PrimaryColumn({ type: 'varchar' })
  scope!: string;

  @Column({ type: 'integer', nullable: true })
  mtimeMs?: number | null;

  @Column({ type: 'integer', nullable: true })
  byteOffset?: number | null;

  @Column({ type: 'varchar', nullable: true })
  cursorValue?: string | null;

  @Column({ type: 'integer' })
  updatedAtMs!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
