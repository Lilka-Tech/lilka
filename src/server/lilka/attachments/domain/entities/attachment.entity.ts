import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class AttachmentEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column()
  mimeType!: string;

  @Column('integer')
  size!: number;

  /** Absolute path on disk where the upload is stored. */
  @Column()
  filePath!: string;

  @Column({ nullable: true })
  storagePath?: string | null;

  @Column({ nullable: true })
  sha256?: string | null;

  @Column({ nullable: true })
  userProfileId?: string | null;

  @CreateDateColumn()
  createdAt!: Date;
}
