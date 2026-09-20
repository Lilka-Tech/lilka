import { Column, Entity, Index, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { GuideEntity } from './guide.entity';

@Entity()
@Index(['agentId', 'guideId'], { unique: true })
export class AgentGuideBindingEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'uuid' }) agentId!: string;
  @Column({ type: 'uuid' }) guideId!: string;
  /** @deprecated Compatibility mirror; use alwaysLoadForAgent. */
  @Column({ type: 'varchar', default: 'available' }) mode!: 'available' | 'required';
  @Column({ default: false }) alwaysLoadForAgent!: boolean;
  @ManyToOne(
    () => GuideEntity,
    (guide) => guide.bindings,
    { onDelete: 'CASCADE' },
  )
  guide!: Relation<GuideEntity>;
}
