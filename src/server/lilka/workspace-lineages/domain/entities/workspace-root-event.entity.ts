import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
@Index(['projectId', 'sequence'], { unique: true })
@Index(['idempotencyKey'], { unique: true })
export class WorkspaceRootEventEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('text') projectId!: string;
  @Column('text') rootId!: string;
  @Column('integer') sequence!: number;
  @Column('text') type!: string;
  @Column('text') idempotencyKey!: string;
  @Column('simple-json', { nullable: true }) payload?: Record<string, unknown> | null;
  @Column({ type: 'datetime' }) occurredAt!: Date;
  @CreateDateColumn() createdAt!: Date;
}
