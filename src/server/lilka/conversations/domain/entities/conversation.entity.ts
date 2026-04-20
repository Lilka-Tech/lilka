import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { ConversationMessage } from '../types/conversation.type';

export type ConversationKind = 'agent' | 'agency';

@Entity()
export class ConversationEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  title!: string;

  @Column({ type: 'varchar' })
  kind!: ConversationKind;

  @Column()
  targetId!: string;

  @Column({ type: 'simple-json', nullable: true })
  messages?: ConversationMessage[];

  @Column({ default: false })
  pinned!: boolean;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
