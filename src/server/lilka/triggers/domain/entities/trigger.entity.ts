import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class TriggerEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ default: 'file-watch' })
  type!: 'file-watch' | 'cron';

  @Column({ nullable: true })
  folderPath!: string | null;

  @Column()
  agencyId!: string;

  @Column({ default: true })
  isActive!: boolean;

  @Column({ default: true })
  watchForAdditions!: boolean;

  @Column({ default: false })
  watchForModifications!: boolean;

  @Column({ nullable: true })
  filePattern!: string;

  @Column({ nullable: true })
  cronExpression!: string | null;

  @Column({ nullable: true })
  timezone!: string | null;
}
