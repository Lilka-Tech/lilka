import type { IconName } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';

export type PersonalSettingsSection = 'account' | 'lilkagent' | 'appearance' | 'transcription' | 'capture' | 'execution' | 'notifications' | 'updates';
export type ProjectsHubView = 'home' | 'projects' | 'captures' | 'usage' | 'notifications' | 'marketplace' | 'console' | 'settings';

export const PERSONAL_SETTINGS_SECTIONS: readonly {
  id: PersonalSettingsSection;
  label: string;
  icon: IconName;
}[] = [
  { id: 'account', label: uiText('components.account.4d0751'), icon: 'User' },
  { id: 'lilkagent', label: uiText('settings.lilkagent.nav'), icon: 'Agents' },
  {
    id: 'appearance',
    label: uiText('settings.appearance.8ecb9f'),
    icon: 'Settings',
  },
  {
    id: 'transcription',
    label: uiText('console.transcription.cd57aa'),
    icon: 'Mic',
  },
  {
    id: 'capture',
    label: uiText('ambient.settings.nav'),
    icon: 'PlayO',
  },
  {
    id: 'execution',
    label: uiText('console.execution.52a6ac'),
    icon: 'Activity',
  },
  {
    id: 'notifications',
    label: uiText('inbox.notifications.e9c967'),
    icon: 'Bell',
  },
  {
    id: 'updates',
    label: uiText('console.updates.cfeb11'),
    icon: 'Download',
  },
];

export const DEFAULT_PERSONAL_SETTINGS_SECTION: PersonalSettingsSection = 'account';

export const isPersonalSettingsSection = (value: string | undefined): value is PersonalSettingsSection =>
  PERSONAL_SETTINGS_SECTIONS.some((section) => section.id === value);

export const parseProjectsHubView = (value: string | null | undefined): ProjectsHubView => {
  if (
    value === 'home' ||
    value === 'captures' ||
    value === 'usage' ||
    value === 'settings' ||
    value === 'notifications' ||
    value === 'marketplace' ||
    value === 'console'
  )
    return value;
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
  if (view === 'home') return '/projects?view=home';
  const params = new URLSearchParams({ view });
  if (view === 'settings') params.set('section', (section as PersonalSettingsSection) ?? DEFAULT_PERSONAL_SETTINGS_SECTION);
  if (view === 'console' && section) params.set('section', section);
  if (view === 'usage' && section) params.set('project', section);
  if (view === 'marketplace' && section) params.set('category', section);
  return `/projects?${params.toString()}`;
};

/** Keep saved Voice links pointing to Settings › Transcription. */
export const legacyVoiceSettingsPath = (section: string | null | undefined): string | null =>
  section === 'voice' ? personalSettingsPath('transcription') : null;
