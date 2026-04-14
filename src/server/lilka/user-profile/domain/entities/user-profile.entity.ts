import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity()
export class UserProfileEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ nullable: true, unique: true })
  auth0Id!: string | null;

  @Column({ nullable: true })
  email!: string | null;

  @Column({ nullable: true })
  name!: string | null;

  @Column({ nullable: true })
  avatarUrl!: string | null;

  @Column({ default: false })
  isLinked!: boolean;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
