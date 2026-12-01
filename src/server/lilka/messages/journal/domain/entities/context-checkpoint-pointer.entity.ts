import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import type { ContextCheckpointOwnerType } from './context-checkpoint.entity';

@Entity()
@Index(['ownerType', 'ownerId'], { unique: true })
export class ContextCheckpointPointerEntity {
  @PrimaryColumn()
  ownerKey!: string;

  @Column({ type: 'varchar' })
  ownerType!: ContextCheckpointOwnerType;

  @Column()
  ownerId!: string;

  @Column()
  activeCheckpointId!: string;

  @Column('integer')
  activeVersion!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
