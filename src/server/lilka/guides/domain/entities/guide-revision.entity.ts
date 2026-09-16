import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
@Index(['guideId', 'version'], { unique: true })
export class GuideRevisionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'uuid' }) projectId!: string;
  @Column({ type: 'uuid' }) guideId!: string;
  @Column({ type: 'int' }) version!: number;
  @Column({ type: 'varchar' }) contentHash!: string;
  @CreateDateColumn() createdAt!: Date;
}
