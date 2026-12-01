import { describe, expect, it } from 'bun:test';
import {
  isPersonalSettingsSection,
  legacyVoiceSettingsPath,
  PERSONAL_SETTINGS_SECTIONS,
  personalSettingsPath,
} from '@/client/lilka/features/settings/settings-navigation';

describe('personal settings navigation', () => {
  it('keeps personal settings outside Console routes', () => {
    for (const section of PERSONAL_SETTINGS_SECTIONS) expect(personalSettingsPath(section.id).startsWith('/projects?view=settings&section=')).toBe(true);
  });

  it('contains account, private memory and personal preferences', () => {
    expect(PERSONAL_SETTINGS_SECTIONS.map((section) => section.id)).toEqual(['account', 'appearance', 'notifications', 'memory', 'hooks']);
    expect(isPersonalSettingsSection('memory')).toBe(true);
    expect(isPersonalSettingsSection('updates')).toBe(false);
  });

  it('no longer exposes connected accounts in the personal profile (moved to Console)', () => {
    expect(PERSONAL_SETTINGS_SECTIONS.map((section) => section.id)).not.toContain('connections');
    expect(isPersonalSettingsSection('connections')).toBe(false);
  });
});

describe('legacy Voice navigation', () => {
  it('redirects saved profile Voice links to Console transcription', () => {
    expect(legacyVoiceSettingsPath('voice')).toBe('/projects?view=console&section=transcription');
    expect(isPersonalSettingsSection('voice')).toBe(false);
  });

  it('preserves other personal sections', () => {
    expect(legacyVoiceSettingsPath('account')).toBeNull();
    expect(legacyVoiceSettingsPath(undefined)).toBeNull();
  });
});
