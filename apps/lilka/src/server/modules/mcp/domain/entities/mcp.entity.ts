import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity()
export class McpEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column({ type: 'varchar' })
  transport!: 'sse' | 'stdio';

  @Column({ nullable: true })
  command?: string;

  @Column('simple-array', { nullable: true })
  args?: string[];

  @Column({ nullable: true })
  url?: string;

  @Column({ type: 'simple-json', nullable: true })
  envData?: Record<string, string>;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
