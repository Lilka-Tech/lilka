import { describe, expect, it } from 'bun:test';
import {
  handoffSettingsPath,
  isLilkagentSettingsSection,
  isPersonalSettingsSection,
  legacyVoiceSettingsPath,
  lilkagentSettingsPath,
  PERSONAL_SETTINGS_SECTIONS,
  parseHandoffSettingsTab,
  parseProjectsHubView,
  personalSettingsPath,
  projectsHubPath,
  resolveLegacySettingsRedirect,
} from '@/client/lilka/features/settings/settings-navigation';

describe('personal settings navigation', () => {
  it('keeps personal settings outside Console routes', () => {
    for (const section of PERSONAL_SETTINGS_SECTIONS) expect(personalSettingsPath(section.id).startsWith('/projects?view=settings&section=')).toBe(true);
  });

  it('exposes strictly Account, Handoff, and Execution sections', () => {
    expect(PERSONAL_SETTINGS_SECTIONS.map((section) => section.id)).toEqual(['account', 'handoff', 'execution']);
    expect(isPersonalSettingsSection('account')).toBe(true);
    expect(isPersonalSettingsSection('handoff')).toBe(true);
    expect(isPersonalSettingsSection('execution')).toBe(true);
    expect(isPersonalSettingsSection('lilkagent')).toBe(false);
    expect(isPersonalSettingsSection('appearance')).toBe(false);
    expect(isPersonalSettingsSection('transcription')).toBe(false);
    expect(isPersonalSettingsSection('capture')).toBe(false);
    expect(isPersonalSettingsSection('notifications')).toBe(false);
    expect(isPersonalSettingsSection('updates')).toBe(false);
    expect(isPersonalSettingsSection('memory')).toBe(false);
    expect(isPersonalSettingsSection('hooks')).toBe(false);
    expect(isPersonalSettingsSection('connections')).toBe(false);
  });

  it('builds Handoff tab deep-links and parses tab values safely', () => {
    expect(handoffSettingsPath('handoff')).toBe('/projects?view=settings&section=handoff');
    expect(handoffSettingsPath('transcription')).toBe('/projects?view=settings&section=handoff&tab=transcription');
    expect(handoffSettingsPath('annotate')).toBe('/projects?view=settings&section=handoff&tab=annotate');
    expect(handoffSettingsPath('meetings')).toBe('/projects?view=settings&section=handoff&tab=meetings');
    expect(parseHandoffSettingsTab('transcription')).toBe('transcription');
    expect(parseHandoffSettingsTab('annotate')).toBe('annotate');
    expect(parseHandoffSettingsTab('meetings')).toBe('meetings');
    expect(parseHandoffSettingsTab('unknown')).toBe('handoff');
  });
});

describe('legacy Settings redirects', () => {
  it('redirects removed or consolidated sections to their canonical destinations', () => {
    expect(resolveLegacySettingsRedirect('capture')).toBe('/projects?view=settings&section=handoff');
    expect(resolveLegacySettingsRedirect('transcription')).toBe('/projects?view=settings&section=handoff&tab=transcription');
    expect(resolveLegacySettingsRedirect('voice')).toBe('/projects?view=settings&section=handoff&tab=transcription');
    expect(resolveLegacySettingsRedirect('annotate')).toBe('/projects?view=settings&section=handoff&tab=annotate');
    expect(resolveLegacySettingsRedirect('meetings')).toBe('/projects?view=settings&section=handoff&tab=meetings');
    expect(resolveLegacySettingsRedirect('lilkagent')).toBe('/projects?view=home&section=lilkagent');
    expect(resolveLegacySettingsRedirect('appearance')).toBe('/projects?view=settings&section=account');
    expect(resolveLegacySettingsRedirect('notifications')).toBe('/projects?view=settings&section=account');
    expect(resolveLegacySettingsRedirect('updates')).toBe('/projects?view=settings&section=execution');
    expect(resolveLegacySettingsRedirect('account')).toBeNull();
    expect(resolveLegacySettingsRedirect(undefined)).toBeNull();
  });

  it('keeps legacyVoiceSettingsPath pointing to Settings › Handoff › Transcription', () => {
    expect(legacyVoiceSettingsPath('voice')).toBe('/projects?view=settings&section=handoff&tab=transcription');
    expect(legacyVoiceSettingsPath('account')).toBeNull();
    expect(legacyVoiceSettingsPath(undefined)).toBeNull();
  });
});

describe('top-level hub navigation', () => {
  it('supports opening Usage & Costs at the same level as Console and filtering by project', () => {
    expect(parseProjectsHubView('usage')).toBe('usage');
    expect(projectsHubPath('usage')).toBe('/projects?view=usage');
    expect(projectsHubPath('usage', 'proj-123')).toBe('/projects?view=usage&project=proj-123');
  });

  it('supports opening Marketplace directly on the themes category', () => {
    expect(projectsHubPath('marketplace', 'theme')).toBe('/projects?view=marketplace&category=theme');
  });

  it('routes Lil K-agent configuration exclusively under the Home hub item', () => {
    expect(lilkagentSettingsPath()).toBe('/projects?view=home&section=lilkagent');
    expect(projectsHubPath('home')).toBe('/projects?view=home');
    expect(projectsHubPath('home', 'lilkagent')).toBe('/projects?view=home&section=lilkagent');
    expect(isLilkagentSettingsSection('lilkagent')).toBe(true);
    expect(isLilkagentSettingsSection('settings')).toBe(false);
    expect(isLilkagentSettingsSection(null)).toBe(false);
  });
});
