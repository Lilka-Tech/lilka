import type { IconName } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';

export type PersonalSettingsSection = 'account' | 'appearance' | 'notifications' | 'agents' | 'voice' | 'memory' | 'hooks';
export type ProjectsHubView = 'projects' | 'notifications' | 'marketplace' | 'console' | 'settings';

export const PERSONAL_SETTINGS_SECTIONS: readonly { id: PersonalSettingsSection; label: string; icon: IconName }[] = [
  { id: 'account', label: uiText('components.account.4d0751'), icon: 'User' },
  { id: 'appearance', label: uiText('settings.appearance.8ecb9f'), icon: 'Settings' },
  { id: 'notifications', label: uiText('inbox.notifications.e9c967'), icon: 'Bell' },
  { id: 'agents', label: uiText('components.agents.9930c6'), icon: 'Agents' },
  { id: 'voice', label: uiText('components.voice.0d1c9a'), icon: 'Mic' },
  { id: 'memory', label: uiText('console.my.memory.c4baca'), icon: 'Brain' },
  { id: 'hooks', label: 'Hooks', icon: 'Bolt' },
];

export const DEFAULT_PERSONAL_SETTINGS_SECTION: PersonalSettingsSection = 'account';

export const isPersonalSettingsSection = (value: string | undefined): value is PersonalSettingsSection =>
  PERSONAL_SETTINGS_SECTIONS.some((section) => section.id === value);

export const parseProjectsHubView = (value: string | null | undefined): ProjectsHubView => {
  if (value === 'settings' || value === 'notifications' || value === 'marketplace' || value === 'console') return value;
  return 'projects';
};

export const parsePersonalSettingsSection = (value: string | null | undefined): PersonalSettingsSection => {
  const candidate = value ?? undefined;
  return isPersonalSettingsSection(candidate) ? candidate : DEFAULT_PERSONAL_SETTINGS_SECTION;
};

/** Personal settings live inside the projects hub so the main sidebar stays available. */
export const personalSettingsPath = (section: PersonalSettingsSection = DEFAULT_PERSONAL_SETTINGS_SECTION) => `/projects?view=settings&section=${section}`;

export const projectsHubPath = (view: ProjectsHubView = 'projects', section?: PersonalSettingsSection | string): string => {
  if (view === 'projects') return '/projects';
  const params = new URLSearchParams({ view });
  if (view === 'settings') params.set('section', (section as PersonalSettingsSection) ?? DEFAULT_PERSONAL_SETTINGS_SECTION);
  if (view === 'console' && section) params.set('section', section);
  return `/projects?${params.toString()}`;
};
