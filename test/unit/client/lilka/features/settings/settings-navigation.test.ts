import { describe, expect, it } from 'bun:test';
import {
  isPersonalSettingsSection,
  legacyVoiceSettingsPath,
  PERSONAL_SETTINGS_SECTIONS,
  parseProjectsHubView,
  personalSettingsPath,
  projectsHubPath,
} from '@/client/lilka/features/settings/settings-navigation';

describe('personal settings navigation', () => {
  it('keeps personal settings outside Console routes', () => {
    for (const section of PERSONAL_SETTINGS_SECTIONS) expect(personalSettingsPath(section.id).startsWith('/projects?view=settings&section=')).toBe(true);
  });

  it('contains personal settings including transcription, capture, execution, and updates moved out of Console', () => {
    expect(PERSONAL_SETTINGS_SECTIONS.map((section) => section.id)).toEqual([
      'account',
      'lilkagent',
      'appearance',
      'transcription',
      'capture',
      'execution',
      'notifications',
      'updates',
    ]);
    // Memory and hooks are project/agent scoped, never profile settings.
    expect(isPersonalSettingsSection('memory')).toBe(false);
    expect(isPersonalSettingsSection('hooks')).toBe(false);
    expect(isPersonalSettingsSection('updates')).toBe(true);
  });

  it('no longer exposes connected accounts in the personal profile (moved to Console)', () => {
    expect(PERSONAL_SETTINGS_SECTIONS.map((section) => section.id)).not.toContain('connections');
    expect(isPersonalSettingsSection('connections')).toBe(false);
  });
});

describe('legacy Voice navigation', () => {
  it('redirects saved profile Voice links to Settings › Transcription', () => {
    expect(legacyVoiceSettingsPath('voice')).toBe('/projects?view=settings&section=transcription');
    expect(isPersonalSettingsSection('voice')).toBe(false);
  });

  it('preserves other personal sections', () => {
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
});
