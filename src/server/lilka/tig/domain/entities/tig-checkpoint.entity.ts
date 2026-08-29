import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { TigCheckpointSource } from '../enums/tig.enum';

@Entity()
@Index(['scopeId', 'createdAt'])
@Index(['rootMemberId', 'createdAt'])
export class TigCheckpointEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text', { nullable: true })
  rootId?: string | null;

  @Column('text', { nullable: true })
  rootMemberId?: string | null;

  @Column('text', { nullable: true })
  scopeId?: string | null;

  @Column('text', { nullable: true })
  sessionId?: string | null;

  @Column('text', { nullable: true })
  repositoryId?: string | null;

  @Column('text', { default: 'git' })
  driver!: 'git' | 'manifest';

  @Column('text', { nullable: true })
  manifestTreeHash?: string | null;

  @Column('text', { nullable: true })
  parentCheckpointId?: string | null;

  @Column('text')
  gitHeadSha!: string;

  @Column('text')
  treeSha!: string;

  @Column('text')
  checkpointCommitSha!: string;

  @Column('text')
  diffHash!: string;

  @Column('text')
  privateRef!: string;

  @Column('text')
  source!: TigCheckpointSource;

  @Column('text', { nullable: true })
  executionId?: string | null;

  @Column('text', { nullable: true })
  attemptId?: string | null;

  @CreateDateColumn()
  createdAt!: Date;
}
