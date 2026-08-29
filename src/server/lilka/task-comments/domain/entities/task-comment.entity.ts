import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export const TASK_COMMENT_TYPES = ['handoff', 'finding', 'decision', 'risk', 'question', 'validation', 'summary'] as const;
export type TaskCommentType = (typeof TASK_COMMENT_TYPES)[number];

export const TASK_COMMENT_AUTHOR_TYPES = ['agent', 'user', 'system'] as const;
export type TaskCommentAuthorType = (typeof TASK_COMMENT_AUTHOR_TYPES)[number];

export type TaskCommentEvidence = {
  kind: 'message' | 'trace_event' | 'tool_event' | 'file' | 'revision' | 'comment';
  ref: string;
  label?: string;
};

@Entity()
@Index(['taskId', 'createdAt'])
@Index(['tigRootId', 'createdAt'])
@Index(['taskId', 'type', 'createdAt'])
export class TaskCommentEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text')
  taskId!: string;

  @Column('text', { nullable: true })
  tigRootId?: string | null;

  @Column('text', { nullable: true })
  stepId?: string | null;

  @Column('integer', { nullable: true })
  attempt?: number | null;

  @Column('text')
  type!: TaskCommentType;

  @Column('text')
  authorType!: TaskCommentAuthorType;

  @Column('text', { nullable: true })
  authorId?: string | null;

  @Column('text', { nullable: true })
  authorName?: string | null;

  @Column('text')
  body!: string;

  @Column('simple-json', { nullable: true })
  evidence?: TaskCommentEvidence[] | null;

  @CreateDateColumn()
  createdAt!: Date;
}
