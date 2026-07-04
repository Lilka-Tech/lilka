import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type BrowseSessionScope = 'user' | 'project' | 'agency' | 'agent';
export type BrowseSessionTarget = 'local' | 'remote' | 'auto-connect' | 'cdp';
export type BrowseSessionStatus = 'created' | 'starting' | 'active' | 'stopped' | 'error' | 'expired';

export type BrowseSessionMetadata = {
  cdp?: string | null;
  browserbaseContextId?: string | null;
  lastTitle?: string | null;
  lastSnapshot?: string | null;
  lastScreenshotPath?: string | null;
  refreshError?: string | null;
};

@Entity()
export class BrowseSessionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column({ unique: true })
  cliSessionName!: string;

  @Column({ type: 'varchar', default: 'user' })
  scope!: BrowseSessionScope;

  @Column({ nullable: true })
  projectId!: string | null;

  @Column({ nullable: true })
  agencyId!: string | null;

  @Column({ nullable: true })
  agentId!: string | null;

  @Column({ type: 'varchar', default: 'local' })
  target!: BrowseSessionTarget;

  @Column({ default: true })
  headless!: boolean;

  @Column({ default: false })
  defaultForScope!: boolean;

  @Column({ type: 'varchar', default: 'created' })
  status!: BrowseSessionStatus;

  @Column('text', { nullable: true })
  lastUrl!: string | null;

  @Column({ default: false })
  refreshEnabled!: boolean;

  @Column('integer', { default: 30 })
  refreshIntervalMinutes!: number;

  @Column('text', { nullable: true })
  refreshUrl!: string | null;

  @Column('datetime', { nullable: true })
  lastRefreshAt!: Date | null;

  @Column('datetime', { nullable: true })
  lastUsedAt!: Date | null;

  @Column('datetime', { nullable: true })
  lastSnapshotAt!: Date | null;

  @Column('datetime', { nullable: true })
  lastScreenshotAt!: Date | null;

  @Column('simple-json', { nullable: true })
  metadata!: BrowseSessionMetadata | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
