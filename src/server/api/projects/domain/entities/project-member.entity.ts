import { Column, CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { UserEntity } from '../../../users/domain/entities/user.entity';
import { ProjectEntity } from './project.entity';

@Entity('api_project_member')
@Unique(['projectId', 'userId'])
export class ProjectMemberEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => ProjectEntity, { onDelete: 'CASCADE' })
  project!: ProjectEntity;

  @Column()
  projectId!: string;

  @ManyToOne(() => UserEntity)
  user!: UserEntity;

  @Column()
  userId!: string;

  @Column({ type: 'varchar', default: 'editor' })
  role!: string;

  @CreateDateColumn()
  joinedAt!: Date;
}
