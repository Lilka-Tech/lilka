import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { TigMemberStatus } from '../enums/tig.enum';

@Entity()
@Index(['rootId', 'repositoryId'], { unique: true })
export class TigRootMemberEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text')
  rootId!: string;

  @Column('text')
  repositoryId!: string;

  @Column('text', { default: 'git' })
  driver!: 'git' | 'manifest';

  @Column('text')
  repositoryPath!: string;

  @Column('text')
  repositoryRelativePath!: string;

  @Column('text')
  materializedPath!: string;

  @Column('text', { nullable: true })
  currentCheckpointId?: string | null;

  @Column('text', { nullable: true })
  baseBranch?: string | null;

  @Column('text', { default: TigMemberStatus.ACTIVE })
  status!: TigMemberStatus;

  @Column('text', { nullable: true })
  integrationError?: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
