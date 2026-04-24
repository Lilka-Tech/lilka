import { Column, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';

@Entity()
export class ModelEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => ProviderEntity)
  provider!: ProviderEntity;

  @Column()
  name!: string;

  @Column({ default: true })
  supportsTools!: boolean;

  @Column({ default: true })
  supportsStreaming!: boolean;

  @Column({ nullable: true })
  contextWindow?: number;

  @Column({ type: 'simple-json', nullable: true })
  inputModalities?: string[];

  @Column({ type: 'simple-json', nullable: true })
  outputModalities?: string[];

  @Column({ nullable: true })
  openRouterId?: string;

  @Column('real', { nullable: true })
  pricePerMTokensIn?: number | null;

  @Column('real', { nullable: true })
  pricePerMTokensOut?: number | null;
}
