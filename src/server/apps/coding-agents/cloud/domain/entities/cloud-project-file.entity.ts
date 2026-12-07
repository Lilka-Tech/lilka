import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';

export type CloudProjectFileState = 'active' | 'read_only' | 'archived';

@Entity('cloud_project_file')
@Unique(['projectId', 'path'])
export class CloudProjectFileEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() tenantId!: string;
  @Column() projectId!: string;
  @Column() path!: string;
  @Column() objectKey!: string;
  @Column() checksum!: string;
  @Column({ type: 'bigint' }) size!: number;
  @Column({ default: 1 }) version!: number;
  @Column({ type: 'varchar', default: 'active' }) state!: CloudProjectFileState;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
