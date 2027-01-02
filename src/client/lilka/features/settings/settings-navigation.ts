import type { IconName } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';

export type PersonalSettingsSection = 'account' | 'handoff' | 'execution';
export type HandoffSettingsTab = 'handoff' | 'transcription' | 'annotate' | 'meetings';
export type ProjectsHubView = 'home' | 'projects' | 'captures' | 'usage' | 'marketplace' | 'console' | 'settings';

export const PERSONAL_SETTINGS_SECTIONS: readonly {
  id: PersonalSettingsSection;
  label: string;
  icon: IconName;
}[] = [
  { id: 'account', label: uiText('components.account.4d0751'), icon: 'User' },
  { id: 'handoff', label: uiText('ambient.settings.nav'), icon: 'Zap' },
  { id: 'execution', label: uiText('console.execution.52a6ac'), icon: 'Activity' },
];

export const DEFAULT_PERSONAL_SETTINGS_SECTION: PersonalSettingsSection = 'account';
export const DEFAULT_HANDOFF_SETTINGS_TAB: HandoffSettingsTab = 'handoff';
export const LILKAGENT_SETTINGS_SECTION = 'lilkagent';

export const isPersonalSettingsSection = (value: string | undefined): value is PersonalSettingsSection =>
  PERSONAL_SETTINGS_SECTIONS.some((section) => section.id === value);

export const isLilkagentSettingsSection = (value: string | null | undefined): boolean => value === LILKAGENT_SETTINGS_SECTION;

export const parseHandoffSettingsTab = (value: string | null | undefined): HandoffSettingsTab => {
  if (value === 'transcription' || value === 'annotate' || value === 'meetings' || value === 'handoff') return value;
  return DEFAULT_HANDOFF_SETTINGS_TAB;
};

export const parseProjectsHubView = (value: string | null | undefined): ProjectsHubView => {
  if (value === 'home' || value === 'captures' || value === 'usage' || value === 'settings' || value === 'marketplace' || value === 'console') return value;
  return 'projects';
};

export const parsePersonalSettingsSection = (value: string | null | undefined): PersonalSettingsSection => {
  const candidate = value ?? undefined;
  return isPersonalSettingsSection(candidate) ? candidate : DEFAULT_PERSONAL_SETTINGS_SECTION;
};

/** Personal settings live inside the projects hub so the main sidebar stays available. */
export const personalSettingsPath = (section: PersonalSettingsSection = DEFAULT_PERSONAL_SETTINGS_SECTION) => `/projects?view=settings&section=${section}`;

/** Lil K-agent configuration lives under the Home (`Lil K-agent`) item in the main menu. */
export const lilkagentSettingsPath = (): string => `/projects?view=home&section=${LILKAGENT_SETTINGS_SECTION}`;

export const handoffSettingsPath = (tab: HandoffSettingsTab = DEFAULT_HANDOFF_SETTINGS_TAB): string => {
  if (tab === DEFAULT_HANDOFF_SETTINGS_TAB) return personalSettingsPath('handoff');
  return `/projects?view=settings&section=handoff&tab=${tab}`;
};

export const projectsHubPath = (view: ProjectsHubView = 'projects', section?: PersonalSettingsSection | string): string => {
  if (view === 'projects') return '/projects';
  if (view === 'home') return section === LILKAGENT_SETTINGS_SECTION ? lilkagentSettingsPath() : '/projects?view=home';
  const params = new URLSearchParams({ view });
  if (view === 'settings') params.set('section', (section as PersonalSettingsSection) ?? DEFAULT_PERSONAL_SETTINGS_SECTION);
  if (view === 'console' && section) params.set('section', section);
  if (view === 'usage' && section) params.set('project', section);
  if (view === 'marketplace' && section) params.set('category', section);
  return `/projects?${params.toString()}`;
};

/**
 * Redirects removed or consolidated Settings sections to their canonical home:
 * - `lilkagent` -> Lil K-agent › Settings (under the Home main-menu item)
 * - `appearance` -> Marketplace › Themes
 * - `capture` -> Settings › Handoff
 * - `transcription` / `voice` -> Settings › Handoff (Transcription tab)
 * - `annotate` -> Settings › Handoff (Annotate tab)
 * - `notifications` -> Settings › Account (notified events live in the bell popover)
 * - `updates` -> Settings › Execution
 */
export const resolveLegacySettingsRedirect = (section: string | null | undefined): string | null => {
  switch (section) {
    case 'capture':
      return personalSettingsPath('handoff');
    case 'transcription':
    case 'voice':
      return handoffSettingsPath('transcription');
    case 'annotate':
      return handoffSettingsPath('annotate');
    case 'meetings':
      return handoffSettingsPath('meetings');
    case 'lilkagent':
      return lilkagentSettingsPath();
    case 'appearance':
      return personalSettingsPath('account');
    case 'notifications':
      return personalSettingsPath('account');
    case 'updates':
      return personalSettingsPath('execution');
    default:
      return null;
  }
};

/** Keep saved Voice links pointing to Settings › Handoff › Transcription. */
export const legacyVoiceSettingsPath = (section: string | null | undefined): string | null =>
  section === 'voice' ? handoffSettingsPath('transcription') : null;
