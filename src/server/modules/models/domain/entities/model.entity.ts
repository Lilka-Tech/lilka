import { Column, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { ProviderEntity } from '@/server/modules/providers/domain/entities/provider.entity';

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

  @Column('decimal', { precision: 15, scale: 6, default: 0 })
  inputPricePerToken!: number;

  @Column('decimal', { precision: 15, scale: 6, default: 0 })
  outputPricePerToken!: number;
}
