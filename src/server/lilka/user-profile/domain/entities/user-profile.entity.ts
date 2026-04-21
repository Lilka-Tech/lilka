import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type UserPlan = 'free' | 'pro' | 'team';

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

  @Column({ type: 'varchar', default: 'free' })
  plan!: UserPlan;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
