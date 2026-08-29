import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique } from 'typeorm';

@Entity('harness_trust_decision')
@Unique(['projectId', 'resourcePath', 'digest'])
@Index(['projectId', 'resourcePath'])
export class HarnessTrustDecisionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') projectId!: string;
  @Column() resourcePath!: string;
  @Column() resourceType!: string;
  @Column({ length: 64 }) digest!: string;
  @Column() decision!: 'trusted' | 'rejected';
  @Column({ type: 'text', nullable: true }) reason!: string | null;
  @Column({ nullable: true }) userId!: string | null;
  @CreateDateColumn() createdAt!: Date;
}
