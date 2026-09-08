import { Column, Entity, Index, PrimaryGeneratedColumn, Unique } from 'typeorm';

export type WorkspaceTrust = 'untrusted' | 'trusted';
export type WorkspaceReviewStatus = 'pending' | 'approved' | 'rejected';

abstract class ProjectWorkspaceRecord {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid')
  @Index()
  projectId!: string;

  @Column()
  ref!: string;

  @Column({ type: 'varchar', default: 'untrusted' })
  trust!: WorkspaceTrust;

  @Column({ type: 'varchar', default: 'pending' })
  reviewStatus!: WorkspaceReviewStatus;
}

@Entity()
@Unique(['projectId', 'ref'])
export class ProjectWorkspaceBundleEntity extends ProjectWorkspaceRecord {
  @Column()
  status!: string;

  @Column({ type: 'integer', default: 1 })
  schemaVersion!: number;
}

@Entity()
@Unique(['projectId', 'ref'])
export class ProjectWorkspaceLineageEntity extends ProjectWorkspaceRecord {
  @Column()
  bundleRef!: string;

  @Column()
  repositoryRelativePath!: string;

  @Column()
  destinationBranch!: string;

  @Column()
  baseSha!: string;

  @Column()
  continuationHeadSha!: string;

  @Column()
  status!: string;

  @Column({ default: false })
  pendingFeedback!: boolean;
}

@Entity()
@Unique(['projectId', 'ref'])
export class ProjectWorkspaceRevisionSetEntity extends ProjectWorkspaceRecord {
  @Column()
  bundleRef!: string;

  @Column()
  status!: string;
}

@Entity()
@Unique(['revisionSetId', 'repositoryRelativePath'])
export class ProjectWorkspaceRevisionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid')
  @Index()
  revisionSetId!: string;

  @Column()
  repositoryRelativePath!: string;

  @Column()
  baseSha!: string;

  @Column()
  headSha!: string;
}

@Entity()
@Unique(['projectId', 'ref'])
export class ProjectWorkspacePromotionEntity extends ProjectWorkspaceRecord {
  @Column()
  lineageRef!: string;

  @Column()
  revisionSetRef!: string;

  @Column()
  destinationBranch!: string;

  @Column({ type: 'varchar', nullable: true })
  promotedSha!: string | null;

  @Column()
  status!: string;
}
