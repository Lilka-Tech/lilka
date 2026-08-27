import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('cloud_artifact')
export class CloudArtifactEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index({ unique: true }) @Column() digest!: string;
  @Column() publisherId!: string;
  @Column({ type: 'simple-json' }) manifest!: Record<string, unknown>;
  @Column({ type: 'simple-json' }) snapshot!: Record<string, unknown>;
  @Column({ type: 'simple-json' }) validationReport!: Record<string, unknown>;
  @Column({ default: 'pending' }) status!: string;
  @Column({ nullable: true }) suspendedAt!: Date | null;
  @CreateDateColumn() createdAt!: Date;
}

@Entity('cloud_deployment')
@Index(['tenantId', 'name'], { unique: true })
export class CloudDeploymentEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() tenantId!: string;
  @Column() name!: string;
  @Column({ default: 'draft' }) status!: string;
  @Column({ nullable: true }) activeRevisionId!: string | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}

@Entity('cloud_deployment_revision')
@Index(['deploymentId', 'revision'], { unique: true })
export class CloudDeploymentRevisionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() deploymentId!: string;
  @Column() tenantId!: string;
  @Column() revision!: number;
  @Column() artifactDigest!: string;
  @Column() targetKind!: string;
  @Column({ type: 'simple-json' }) policy!: Record<string, unknown>;
  @Column({ type: 'simple-json' }) bindings!: Record<string, string>;
  @CreateDateColumn() createdAt!: Date;
}

@Entity('cloud_run')
@Index(['tenantId', 'idempotencyKey'], { unique: true })
export class CloudRunEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() tenantId!: string;
  @Column() deploymentId!: string;
  @Column() deploymentRevisionId!: string;
  @Column() artifactDigest!: string;
  @Column() idempotencyKey!: string;
  @Column({ type: 'simple-json' }) trigger!: Record<string, unknown>;
  @Column() inputRef!: string;
  @Column({ default: 'queued' }) status!: string;
  @Column({ type: 'simple-json', nullable: true }) outcome!: Record<string, unknown> | null;
  @Column({ nullable: true }) cancelRequestedAt!: Date | null;
  @Column({ nullable: true }) terminalAt!: Date | null;
  @CreateDateColumn() createdAt!: Date;
}

@Entity('cloud_run_attempt')
@Index(['runId', 'number'], { unique: true })
export class CloudRunAttemptEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() runId!: string;
  @Column() number!: number;
  @Column() status!: string;
  @Column() leaseOwner!: string;
  @Column() leaseExpiresAt!: Date;
  @Column({ nullable: true }) sandboxId!: string | null;
  @Column({ type: 'simple-json', nullable: true }) usage!: Record<string, unknown> | null;
  @Column({ nullable: true }) errorCode!: string | null;
  @Column({ nullable: true }) startedAt!: Date | null;
  @Column({ nullable: true }) terminalAt!: Date | null;
}

@Entity('cloud_run_outbox')
export class CloudRunOutboxEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() schemaVersion!: number;
  @Column() tenantId!: string;
  @Index({ unique: true }) @Column() runId!: string;
  @Column({ default: 0 }) priority!: number;
  @Column() availableAt!: Date;
  @Column({ nullable: true }) publishedAt!: Date | null;
  @Column({ nullable: true }) deadLetteredAt!: Date | null;
  @Column({ default: 0 }) attempts!: number;
}

@Entity('cloud_run_event')
@Index(['runId', 'sequence'], { unique: true })
export class CloudRunEventEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() runId!: string;
  @Column() sequence!: number;
  @Column() type!: string;
  @Column({ type: 'simple-json' }) payload!: Record<string, unknown>;
  @CreateDateColumn() occurredAt!: Date;
}

@Entity('cloud_run_artifact')
export class CloudRunArtifactEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() runId!: string;
  @Column() tenantId!: string;
  @Column() name!: string;
  @Index({ unique: true }) @Column() objectKey!: string;
  @Column() checksum!: string;
  @Column('bigint') size!: number;
  @Column() mimeType!: string;
  @Column() status!: string;
  @Column({ nullable: true }) expiresAt!: Date | null;
}
