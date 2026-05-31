import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class PublishedCatalogArtifactEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true })
  artifactKey!: string;

  @Column()
  ref!: string;

  @Column({ type: 'varchar' })
  kind!: string;

  @Column({ nullable: true })
  version!: string | null;

  @Column()
  publisherId!: string;

  @Column({ type: 'simple-json' })
  payload!: Record<string, unknown>;

  @CreateDateColumn()
  createdAt!: Date;
}
