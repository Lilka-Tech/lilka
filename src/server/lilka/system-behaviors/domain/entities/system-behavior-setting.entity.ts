import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity()
@Index('UQ_system_behavior_scope', ['behaviorKey', 'projectId'], { unique: true })
export class SystemBehaviorSettingEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'varchar' }) behaviorKey!: string;
  @Column({ type: 'varchar', nullable: true }) projectId?: string | null;
  @Column({ type: 'boolean' }) enabled!: boolean;
  @Column({ type: 'simple-json', default: '{}' }) prompts!: Record<string, string>;
  @Column({ type: 'varchar' }) defaultVersion!: string;
  @Column({ type: 'boolean', default: false }) customized!: boolean;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
