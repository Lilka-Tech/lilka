import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { ProviderName } from '@/server/shared/domain/enums/provider-name.enum';

@Entity()
export class ProviderEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar' })
  name!: ProviderName;

  @Column()
  baseUrl!: string;

  @Column({ nullable: true })
  apiKey?: string;
}
