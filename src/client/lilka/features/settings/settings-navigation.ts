import type { IconName } from '@/client/lilka/components/atoms/Icon';

export type PersonalSettingsSection = 'account' | 'connections' | 'appearance' | 'notifications' | 'agents' | 'voice' | 'memory';

export const PERSONAL_SETTINGS_SECTIONS: readonly { id: PersonalSettingsSection; label: string; icon: IconName }[] = [
  { id: 'account', label: 'Conta', icon: 'User' },
  { id: 'connections', label: 'Contas conectadas', icon: 'Lock' },
  { id: 'appearance', label: 'Aparência', icon: 'Settings' },
  { id: 'notifications', label: 'Notificações', icon: 'Bell' },
  { id: 'agents', label: 'Agentes', icon: 'Agents' },
  { id: 'voice', label: 'Voz', icon: 'Mic' },
  { id: 'memory', label: 'Minha memória', icon: 'Brain' },
];

export const DEFAULT_PERSONAL_SETTINGS_SECTION: PersonalSettingsSection = 'account';
export const personalSettingsPath = (section: PersonalSettingsSection) => `/settings/${section}`;
export const isPersonalSettingsSection = (value: string | undefined): value is PersonalSettingsSection =>
  PERSONAL_SETTINGS_SECTIONS.some((section) => section.id === value);

/** Account tabs shown in the title bar when on the profile page. */
export type AccountTabId = 'perfil' | 'configuracoes';

/** The "Perfil" tab holds only the account/login section. */
export const PROFILE_TAB_SECTIONS: readonly PersonalSettingsSection[] = ['account'];

/** The "Configurações" tab holds the actual settings sections. */
export const SETTINGS_TAB_SECTIONS: readonly PersonalSettingsSection[] = ['connections', 'appearance', 'notifications', 'agents', 'voice', 'memory'];

export const DEFAULT_SETTINGS_TAB_SECTION: PersonalSettingsSection = 'appearance';

/** Resolves which title-bar account tab a settings section belongs to. */
export function accountTabForSection(section: PersonalSettingsSection): AccountTabId {
  return PROFILE_TAB_SECTIONS.includes(section) ? 'perfil' : 'configuracoes';
}
