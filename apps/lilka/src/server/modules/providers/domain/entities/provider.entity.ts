import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class ProviderEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column()
  baseUrl!: string;

  @Column({ nullable: true })
  apiKey?: string;
}
