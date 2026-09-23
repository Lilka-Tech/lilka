import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { type DecisionGraphV1 } from '@/server/shared/types/decision-graph';

export const DEFAULT_DECISION_ENGINE_ID = '00000000-0000-4000-8000-000000000042';

@Entity()
export class DecisionEngineEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'varchar' }) name!: string;
  @Column({ type: 'text', default: '' }) description!: string;
  @Column({ type: 'varchar', nullable: true }) projectId!: string | null;
  @Column({ type: 'boolean', default: false }) isDefault!: boolean;
  @Column({ type: 'integer', default: 1 }) revision!: number;
  @Column({ type: 'simple-json' }) graph!: DecisionGraphV1;
}
