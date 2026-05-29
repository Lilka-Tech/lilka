import type { UUID } from '@/server/shared/types/uuid';
import '@/server/shared/zod/typeorm-zod.schema';
import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { FilesystemSnapshotEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-snapshot.entity';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableUuidSchema } from '@/server/shared/zod/zod.schema';

@Entity()
export class FilesystemVersioningEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @Column({ type: 'text' })
  operation!: string;

  @Column({ type: 'text', default: 'captured' })
  status!: string;

  @ZodColumn({ type: 'text', nullable: true }, NullableUuidSchema)
  conversationId!: UUID | null;

  @ZodColumn({ type: 'text', nullable: true }, NullableUuidSchema)
  messageId!: UUID | null;

  @ZodColumn({ type: 'text', nullable: true }, NullableUuidSchema)
  agentRunId!: UUID | null;

  @Column({ type: 'text', nullable: true })
  reason!: string | null;

  @Column({ type: 'text', nullable: true })
  error!: string | null;

  @ZodColumn({ type: 'text', nullable: true }, NullableUuidSchema)
  filesystemSnapshotId!: UUID | null;

  @ManyToOne(() => FilesystemSnapshotEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'filesystemSnapshotId' })
  filesystemSnapshot!: Relation<FilesystemSnapshotEntity> | null;

  @Column({ type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;

  @Column({ type: 'datetime', nullable: true })
  appliedAt!: Date | null;

  @Column({ type: 'datetime', nullable: true })
  rolledBackAt!: Date | null;

  filesystem?: FilesystemSnapshotEntity;
  snapshots?: FilesystemSnapshotEntity[];
  entries?: FilesystemSnapshotEntity[];
  path?: string;
  sourcePath?: string;
  destinationPath?: string;
  snapshotId?: UUID;
  entryCount?: number;
  success?: boolean;
}
