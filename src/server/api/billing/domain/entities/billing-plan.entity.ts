import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export interface PlanLimits {
  webhookEndpoints: number;
  monthlyTriggers: number;
  concurrentRuns: number;
  monthlyComputeMs: number;
  monthlyBudgetCents: number;
}
@Entity('billing_plan')
@Index(['code', 'version'], { unique: true })
export class BillingPlanEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() code!: string;
  @Column() version!: number;
  @Column() name!: string;
  @Column({ type: 'simple-json' }) capabilities!: string[];
  @Column({ type: 'simple-json' }) limits!: PlanLimits;
  @Column({ default: true }) active!: boolean;
  @CreateDateColumn() createdAt!: Date;
}
