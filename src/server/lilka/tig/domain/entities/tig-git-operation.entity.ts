import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { TigGitOperationStatus } from '../enums/tig.enum';

@Entity()
@Index(['scopeId', 'turnId', 'createdAt'])
export class TigGitOperationEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text')
  scopeId!: string;

  @Column('text')
  turnId!: string;

  @Column('text', { default: 'USER_MESSAGE' })
  authorizationSource!: 'USER_MESSAGE' | 'USER_TERMINAL' | 'USER_UI';

  @Column('text')
  repositoryId!: string;

  @Column('text')
  operation!: string;

  @Column('simple-json')
  args!: string[];

  @Column('text')
  cwd!: string;

  @Column('text', { nullable: true })
  beforeHeadSha?: string | null;

  @Column('text', { nullable: true })
  afterHeadSha?: string | null;

  @Column('text', { nullable: true })
  branch?: string | null;

  @Column('text', { nullable: true })
  remote?: string | null;

  @Column('text', { nullable: true })
  refspec?: string | null;

  @Column('simple-json', { nullable: true })
  beforeState?: Record<string, unknown> | null;

  @Column('simple-json', { nullable: true })
  afterState?: Record<string, unknown> | null;

  @Column('text', { nullable: true })
  preCheckpointId?: string | null;

  @Column('text', { nullable: true })
  postCheckpointId?: string | null;

  @Column('text', { default: TigGitOperationStatus.RUNNING })
  status!: TigGitOperationStatus;

  @Column('text', { nullable: true })
  error?: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
