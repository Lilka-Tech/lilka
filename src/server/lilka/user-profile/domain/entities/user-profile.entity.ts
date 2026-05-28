import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { UserPlan } from '@/server/shared/enums/auth/user-plan.enum';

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

  @Column({ type: 'varchar', default: UserPlan.FREE })
  plan!: UserPlan;

  @Column({ nullable: true })
  stripeCustomerId?: string | null;

  @Column({ nullable: true })
  stripeSubscriptionId?: string | null;

  @Column({ nullable: true })
  stripeSubscriptionStatus?: string | null;

  @Column({ type: 'datetime', nullable: true })
  planCurrentPeriodEnd?: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
