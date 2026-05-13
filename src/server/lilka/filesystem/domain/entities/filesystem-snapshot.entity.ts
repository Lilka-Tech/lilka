import type { UUID } from 'node:crypto';
import '@/server/shared/zod/typeorm-zod.schema';
import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { FilesystemVersioningEntity } from '@/server/lilka/filesystem-versioning/domain/entities/filesystem-versioning.entity';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableUuidSchema } from '@/server/shared/zod/zod.schema';

@Entity()
export class FilesystemSnapshotEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'text', nullable: true }, NullableUuidSchema)
  versioningId!: UUID | null;

  @ManyToOne(() => FilesystemVersioningEntity, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'versioningId' })
  versioning!: Relation<FilesystemVersioningEntity> | null;

  @Column({ type: 'text', nullable: true })
  operation!: string;

  @Column({ type: 'text', nullable: true })
  path!: string;

  @Column({ type: 'text', nullable: true })
  previousPath!: string | null;

  @Column({ type: 'text', nullable: true })
  nextPath!: string | null;

  @Column({ type: 'boolean', default: false })
  existedBefore!: boolean;

  @Column({ type: 'boolean', default: false })
  isDirectory!: boolean;

  @Column({ type: 'blob', nullable: true })
  content!: Buffer | string | null;

  @Column({ type: 'text', nullable: true })
  contentHash!: string | null;

  @Column({ type: 'integer' })
  size!: number;

  @Column({ type: 'integer', nullable: true })
  mtimeMs!: number | null;

  name?: string;
  extension?: string;
  isFile?: boolean;
  isSymbolicLink?: boolean;
  mtime?: string;
  created?: string;
  modified?: string;
  accessed?: string;
  atime?: string;
  ctime?: string;
  birthtime?: string;
  base64?: string;
  mimeType?: string;
  success?: boolean;
  snapshotId?: UUID;
  filePath?: string;
  line?: number;
  identical?: boolean;
  hashA?: string;
  hashB?: string;
  sizeA?: number;
  sizeB?: number;
  updatedAt!: Date;
  createdAt!: Date;
  mode!: number;
  uid?: number;
  gid?: number;
  permissions?: string;
  stringContent?: string;
}
