import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { TigSessionStatus } from '../enums/tig.enum';

@Entity()
@Index(['scopeId', 'repositoryId'], { unique: true })
export class TigSessionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text')
  rootId!: string;

  @Column('text')
  rootMemberId!: string;

  @Column('text')
  scopeId!: string;

  @Column('text')
  repositoryId!: string;

  @Column('text', { default: 'git' })
  driver!: 'git' | 'manifest';

  @Column('text')
  workspacePath!: string;

  @Column('text')
  baseCheckpointId!: string;

  @Column('text', { nullable: true })
  currentCheckpointId?: string | null;

  @Column('text', { nullable: true })
  baseBranch?: string | null;

  @Column('text', { default: TigSessionStatus.ACTIVE })
  status!: TigSessionStatus;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
