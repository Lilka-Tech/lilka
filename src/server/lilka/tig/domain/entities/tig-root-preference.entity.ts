import { Column, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity()
@Index(['userId', 'projectId'], { unique: true })
export class TigRootPreferenceEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('text') userId!: string;
  @Column('text') projectId!: string;
  @Column('text') rootId!: string;
  @UpdateDateColumn() updatedAt!: Date;
}
