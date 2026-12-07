import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

export type ProjectSharingStatus = 'active' | 'read_only' | 'archived';

@Entity('cloud_project_sharing_state')
export class ProjectSharingStateEntity {
  @PrimaryColumn() projectId!: string;
  @Column() tenantId!: string;
  @Column({ type: 'varchar', default: 'active' }) status!: ProjectSharingStatus;
  @Column({ nullable: true }) readOnlySince!: Date | null;
  @Column({ nullable: true }) retentionEndsAt!: Date | null;
  @UpdateDateColumn() updatedAt!: Date;
}
