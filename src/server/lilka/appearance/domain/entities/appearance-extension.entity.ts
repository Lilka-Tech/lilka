import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import type { ColorThemeManifest, IconThemeManifest, InstalledAppearanceExtension, ProductIconThemeManifest } from '@/server/shared/schemas/appearance-schemas';

@Entity()
export class AppearanceExtensionEntity {
  @PrimaryColumn()
  id!: string;

  @Column({ nullable: true })
  publisher!: string | null;

  @Column()
  name!: string;

  @Column({ nullable: true })
  version!: string | null;

  @Column({ nullable: true })
  displayName!: string | null;

  @Column({ type: 'text' })
  source!: InstalledAppearanceExtension['source'];

  @Column({ type: 'simple-json' })
  iconThemes!: IconThemeManifest[];

  @Column({ type: 'simple-json' })
  colorThemes!: ColorThemeManifest[];

  @Column({ type: 'simple-json', nullable: true })
  productIconThemes!: ProductIconThemeManifest[] | null;

  @Column({ nullable: true })
  installedPath!: string | null;

  @Column({ default: true })
  enabled!: boolean;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
