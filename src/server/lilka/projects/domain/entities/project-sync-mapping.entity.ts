import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import type { HarnessRefType } from '@/server/shared/helpers/harness-ref.helper';

@Entity()
@Unique('UQ_project_sync_mapping_ref', ['projectId', 'harnessRef'])
@Index('IDX_project_sync_mapping_local', ['projectId', 'entityType', 'localId'])
export class ProjectSyncMappingEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  projectId!: string;

  @Column({ type: 'varchar' })
  entityType!: HarnessRefType;

  @Column({ type: 'uuid', nullable: true })
  localId?: string | null;

  @Column({ type: 'varchar' })
  harnessRef!: string;

  @Column({ type: 'varchar', nullable: true })
  remoteRef?: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
