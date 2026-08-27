import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
@Index(['conversationId', 'ordinal'], { unique: true })
export class ConversationWorkspaceSegmentEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('text') conversationId!: string;
  @Column('integer') ordinal!: number;
  @Column('simple-json') rootSelection!: Record<string, string>;
  @Column('simple-json') lineageIds!: string[];
  @Column('simple-json') branches!: Record<string, string>;
  @Column({ type: 'datetime', nullable: true }) endedAt?: Date | null;
  @CreateDateColumn() startedAt!: Date;
}
