import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import type { CustomToolExecutor, ToolPermissionManifest } from '@/server/shared/schemas/custom-tool.schema';
import { ToolGroupEntity } from './tool-group.entity';

@Entity('tools')
@Index('IDX_tools_project_runtime_name', ['projectId', 'runtimeName'], { unique: true })
@Index('IDX_tools_project_ref', ['projectId', 'ref'], { unique: true })
export class ToolEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column()
  description!: string;

  @Column()
  source!: string;

  @Column({ type: 'simple-json' })
  parametersSchema!: Record<string, unknown>;

  @Column({ default: false })
  descriptionEdited!: boolean;

  @Column({ nullable: true })
  groupId!: string | null;

  @Column({ type: 'varchar', default: 'builtin' })
  kind!: 'builtin' | 'custom';

  @Column({ type: 'varchar', nullable: true })
  projectId!: string | null;

  @Column({ type: 'varchar', nullable: true })
  ref!: string | null;

  @Column({ type: 'varchar', nullable: true })
  runtimeName!: string | null;

  @Column({ type: 'varchar', nullable: true })
  displayName!: string | null;

  @Column({ type: 'simple-json', nullable: true })
  executor!: CustomToolExecutor | null;

  @Column({ type: 'simple-json', nullable: true })
  outputSchema!: Record<string, unknown> | null;

  @Column({ type: 'simple-json', nullable: true })
  permissionManifest!: ToolPermissionManifest | null;

  @Column({ type: 'simple-json', nullable: true })
  compatibility!: Record<string, unknown> | null;

  @Column({ type: 'varchar', nullable: true })
  version!: string | null;

  @Column({ type: 'varchar', nullable: true })
  digest!: string | null;

  @Column({ type: 'varchar', default: 'ready' })
  status!: 'ready' | 'review-required' | 'configuration-required' | 'entitlement-required' | 'incompatible' | 'suspended' | 'disabled' | 'update-available';

  @Column({ type: 'simple-json', nullable: true })
  origin!: Record<string, unknown> | null;

  @Column({ type: 'varchar', nullable: true })
  packRef!: string | null;

  @ManyToOne(() => ToolGroupEntity, { nullable: true })
  @JoinColumn({ name: 'groupId' })
  group!: ToolGroupEntity | null;
}
