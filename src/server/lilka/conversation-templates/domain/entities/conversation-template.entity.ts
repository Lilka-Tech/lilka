import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';

@Entity()
export class ConversationTemplateEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: UUID;

  @Column()
  projectId!: string;

  @Column()
  name!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ nullable: true })
  agentId!: string | null;

  @Column({ type: 'text' })
  starterPrompt!: string;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
