import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { ProviderName } from '@/server/shared/enums/provider-name.enum';

@Entity()
export class ProviderEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar' })
  name!: ProviderName | string;

  @Column()
  baseUrl!: string;

  @Column({ nullable: true })
  apiKey?: string;

  @Column({ type: 'simple-json', nullable: true })
  authFields?: ProviderAuthField[];
}

export type ProviderAuthFieldTarget = 'header' | 'query' | 'body';

export type ProviderAuthField = {
  target: ProviderAuthFieldTarget;
  name: string;
  value: string;
  prefix?: string;
};
