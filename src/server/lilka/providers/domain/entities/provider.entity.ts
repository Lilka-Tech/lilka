import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { AuthFieldTarget } from '@/server/shared/enums/auth/auth-field-target.enum';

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
  credentials?: ProviderCredential[];

  @Column({ type: 'simple-json', nullable: true })
  authFields?: ProviderAuthField[];

  @Column({ default: false })
  configurationRequired!: boolean;

  @Column({ type: 'varchar', default: ProviderBillingMode.UNKNOWN })
  billingMode!: ProviderBillingMode;
}

export type ProviderAuthFieldTarget = AuthFieldTarget;

export type ProviderAuthField = {
  target: ProviderAuthFieldTarget;
  name: string;
  value: string;
  prefix?: string;
};

export type ProviderCredential = { id: string; name: string; apiKey: string };
