import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class AppearancePreferenceEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ nullable: true })
  activeThemeId!: string | null;

  @Column({ nullable: true })
  activeIconThemeId!: string | null;

  @Column({ default: 'left' })
  workspaceNavPlacement!: 'left' | 'top' | 'bottom';

  @Column({ default: 'left' })
  codeActivityPlacement!: 'left' | 'top' | 'bottom';

  @Column({ default: 'right' })
  codeChatPlacement!: 'right' | 'left' | 'bottom';

  @Column({ default: 'bottom' })
  codePanelPlacement!: 'bottom' | 'right';
}
