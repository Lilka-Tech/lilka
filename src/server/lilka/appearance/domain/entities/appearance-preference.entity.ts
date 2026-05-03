import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { BUILTIN_COLOR_THEME_ID, BUILTIN_ICON_THEME_ID, DEFAULT_CODE_HIDDEN_FILE_PATTERNS } from '@/server/shared/schemas/appearance-schemas';

@Entity()
export class AppearancePreferenceEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ nullable: true })
  activeThemeId!: string | null;

  @Column({ nullable: true })
  activeIconThemeId!: string | null;

  @Column({ default: BUILTIN_COLOR_THEME_ID })
  colorThemeId!: string;

  @Column({ default: BUILTIN_ICON_THEME_ID })
  defaultIconThemeId!: string;

  @Column({ nullable: true })
  codeIconThemeId!: string | null;

  @Column({ nullable: true })
  coworkIconThemeId!: string | null;

  @Column({ nullable: true })
  productIconThemeId!: string | null;

  @Column({ default: 'left' })
  workspaceNavPlacement!: 'left' | 'top' | 'bottom';

  @Column({ default: 'left' })
  codeActivityPlacement!: 'left' | 'top' | 'bottom';

  @Column({ default: 'right' })
  codeChatPlacement!: 'right' | 'left' | 'bottom';

  @Column({ default: true })
  codeHideConfiguredFiles!: boolean;

  @Column({ default: false })
  codeShowGitIgnoredFiles!: boolean;

  @Column('simple-array', { default: DEFAULT_CODE_HIDDEN_FILE_PATTERNS.join(',') })
  codeHiddenFilePatterns!: string[];
}
