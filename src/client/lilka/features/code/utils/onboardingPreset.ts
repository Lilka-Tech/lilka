import type { FileViewPreset } from '@/shared/helpers/file-type-classifier.helper';

/**
 * First-run view-preference onboarding logic (AD-006/AD-010).
 *
 * Kept as a pure unit so the decision — when to show the prompt and what to persist for each
 * choice — is testable in isolation from the modal wiring. The flow seeds ONLY the view preset
 * plus the completion flag; it NEVER assigns or suggests a role (ONB-04). Roles are owned by
 * roles-permissions and set by a Manager, never by onboarding.
 */

/** The answer the user gives to the single dev / não-dev question, or skipping the prompt. */
export type OnboardingChoice = 'dev' | 'non-dev' | 'skip';

/**
 * The exact settings mutation onboarding is allowed to produce. It is intentionally narrow:
 * only the view preset and the completion flag. No role field exists here by construction.
 */
export interface OnboardingSettingsUpdate {
  fileViewPreset: FileViewPreset;
  onboardingCompleted: true;
}

/** ONB-01: the prompt shows only when onboarding has not been completed yet. */
export function shouldShowOnboarding(onboardingCompleted: boolean | null | undefined): boolean {
  return onboardingCompleted !== true;
}

/**
 * Maps the user's choice to the preset to persist.
 * ONB-02: dev → ide. ONB-03: não-dev → finder. ONB-05: skip → finder default.
 */
export function presetForChoice(choice: OnboardingChoice): FileViewPreset {
  return choice === 'dev' ? 'ide' : 'finder';
}

/**
 * Builds the settings update to persist for a given choice. Always marks onboarding completed
 * (ONB-05/ONB-07) and carries only the view preset — no role, ever (ONB-04).
 */
export function buildOnboardingUpdate(choice: OnboardingChoice): OnboardingSettingsUpdate {
  return {
    fileViewPreset: presetForChoice(choice),
    onboardingCompleted: true,
  };
}
