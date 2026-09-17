import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
@Index(['projectId', 'guideId', 'createdAt'])
export class GuideReadEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'uuid' }) projectId!: string;
  @Column({ type: 'uuid' }) guideId!: string;
  @Column({ type: 'uuid', nullable: true }) agentId!: string | null;
  @Column({ type: 'varchar', nullable: true }) generationRunId!: string | null;
  @Column({ type: 'int' }) version!: number;
  @Column({ type: 'varchar' }) contentHash!: string;
  @Column({ type: 'int' }) estimatedTokens!: number;
  @CreateDateColumn() createdAt!: Date;
}
