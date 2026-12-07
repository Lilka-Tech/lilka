import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('cloud_secret_metadata')
@Index(['tenantId', 'name'], { unique: true })
export class SecretMetadataEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() tenantId!: string;
  @Column() name!: string;
  @Column() vaultRef!: string;
  @Column({ default: 1 }) version!: number;
  @Column({ default: 'active' }) status!: string;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}

@Entity('cloud_secret_binding')
@Index(['tenantId', 'deploymentRevisionId', 'logicalName'], { unique: true })
export class SecretBindingEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() tenantId!: string;
  @Column() deploymentRevisionId!: string;
  @Column() logicalName!: string;
  @Column() secretMetadataId!: string;
  @Column({ default: true }) required!: boolean;
  @CreateDateColumn() createdAt!: Date;
}
