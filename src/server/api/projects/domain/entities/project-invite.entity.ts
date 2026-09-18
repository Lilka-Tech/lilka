import { Column, CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { UserEntity } from '../../../users/domain/entities/user.entity';
import type { ProjectRole } from '../policies/project-access.policy';
import { ProjectEntity } from './project.entity';

/** A reusable, owner-managed project access secret. The raw token is never persisted. */
@Entity('api_project_invite')
export class ProjectInviteEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => ProjectEntity, { onDelete: 'CASCADE' })
  project!: ProjectEntity;

  @Column()
  projectId!: string;

  @Column({ unique: true })
  tokenHash!: string;

  @ManyToOne(() => UserEntity)
  createdBy!: UserEntity;

  @Column()
  createdById!: string;

  @Column({ type: 'varchar', default: 'non_manager' })
  role!: ProjectRole;

  @Column()
  expiresAt!: Date;

  @Column({ nullable: true })
  revokedAt!: Date | null;

  @CreateDateColumn()
  createdAt!: Date;
}
