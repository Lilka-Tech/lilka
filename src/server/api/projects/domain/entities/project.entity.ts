import { Column, CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { UserEntity } from '../../../users/domain/entities/user.entity';

@Entity('api_project')
export class ProjectEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ length: 100 })
  name!: string;

  @Column({ nullable: true })
  icon!: string | null;
  image!: string | null;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'varchar', default: 'private' })
  visibility!: string;

  @ManyToOne(() => UserEntity)
  owner!: UserEntity;

  @Column()
  ownerId!: string;

  @Column({ nullable: true, unique: true })
  inviteCode!: string | null;

  @Column({ type: 'simple-json' })
  snapshot!: Record<string, unknown>;

  @Column({ default: 1 })
  version!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
