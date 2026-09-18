import { describe, expect, it } from 'bun:test';
import { buildOnboardingUpdate, presetForChoice, shouldShowOnboarding } from '@/client/lilka/features/code/utils/onboardingPreset';

describe('first-run view-preference onboarding', () => {
  // ONB-01: shows only when not yet completed; a completed flag suppresses it (also ONB-08 reuse).
  it('shows the prompt only when onboarding has not been completed', () => {
    expect(shouldShowOnboarding(false)).toBe(true);
    expect(shouldShowOnboarding(undefined)).toBe(true);
    expect(shouldShowOnboarding(null)).toBe(true);
    expect(shouldShowOnboarding(true)).toBe(false);
  });

  // ONB-02: dev → IDE-like preset.
  it('maps a dev answer to the ide preset', () => {
    expect(presetForChoice('dev')).toBe('ide');
    expect(buildOnboardingUpdate('dev').fileViewPreset).toBe('ide');
  });

  // ONB-03: não-dev → Finder-like preset.
  it('maps a não-dev answer to the finder preset', () => {
    expect(presetForChoice('non-dev')).toBe('finder');
    expect(buildOnboardingUpdate('non-dev').fileViewPreset).toBe('finder');
  });

  // ONB-05/ONB-07: skipping applies the finder default and marks onboarding completed.
  it('applies the finder default and marks completed when the prompt is skipped', () => {
    const update = buildOnboardingUpdate('skip');
    expect(update.fileViewPreset).toBe('finder');
    expect(update.onboardingCompleted).toBe(true);
  });

  // ONB-07 companion: every explicit choice also marks completion so the prompt shows once.
  it('marks completion for every explicit choice', () => {
    expect(buildOnboardingUpdate('dev').onboardingCompleted).toBe(true);
    expect(buildOnboardingUpdate('non-dev').onboardingCompleted).toBe(true);
  });

  // ONB-04 (DISCRIMINATING): onboarding NEVER sets or suggests a role. The produced update
  // must carry ONLY view-preset + completion flag — no role field under any choice. This would
  // fail the moment any role mutation is smuggled into the flow.
  it('never writes a role field for any choice', () => {
    for (const choice of ['dev', 'non-dev', 'skip'] as const) {
      const update = buildOnboardingUpdate(choice);
      expect(Object.keys(update).sort()).toEqual(['fileViewPreset', 'onboardingCompleted']);
      expect('role' in update).toBe(false);
      expect(JSON.stringify(update).toLowerCase().includes('role')).toBe(false);
      expect('manager' in update).toBe(false);
    }
  });
});
