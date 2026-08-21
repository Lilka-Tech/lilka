import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { ChangeScopeEventType } from '../enums/change-scope.enum';

@Entity()
@Index(['projectId', 'sequence'], { unique: true })
@Index(['scopeId', 'sequence'])
@Index(['idempotencyKey'], { unique: true })
export class ChangeScopeEventEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text')
  projectId!: string;

  @Column('text')
  scopeId!: string;

  @Column('integer')
  sequence!: number;

  @Column('text')
  type!: ChangeScopeEventType;

  @Column('text')
  idempotencyKey!: string;

  @Column('simple-json', { nullable: true })
  payload?: Record<string, unknown> | null;

  @Column({ type: 'datetime' })
  occurredAt!: Date;

  @CreateDateColumn()
  createdAt!: Date;
}
