import { Column, Entity, Index, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import type { GuideBindingMode } from '../guide.types';
import { GuideEntity } from './guide.entity';

@Entity()
@Index(['agentId', 'guideId'], { unique: true })
export class AgentGuideBindingEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'uuid' }) agentId!: string;
  @Column({ type: 'uuid' }) guideId!: string;
  @Column({ type: 'varchar', default: 'available' }) mode!: GuideBindingMode;
  @ManyToOne(
    () => GuideEntity,
    (guide) => guide.bindings,
    { onDelete: 'CASCADE' },
  )
  guide!: Relation<GuideEntity>;
}
