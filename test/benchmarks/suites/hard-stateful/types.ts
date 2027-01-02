export interface ExtraInvariantCheck {
  id: string;
  description: string;
  check: (workspaceDir: string) => string | null;
}

export interface HardTaskSpec {
  id: string;
  step: number;
  title: string;
  prompt: string;
  forbiddenPaths: readonly string[];
  extraInvariantChecks?: readonly ExtraInvariantCheck[];
  hiddenTestCode: string;
}

export interface HardVerificationResult {
  passed: boolean;
  violations: string[];
  failedInvariants: string[];
  hiddenTestsPassed: number;
  hiddenTestsFailed: number;
}
