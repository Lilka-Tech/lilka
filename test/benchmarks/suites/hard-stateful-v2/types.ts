export interface ExtraInvariantCheckV2 {
  id: string;
  description: string;
  check: (workspaceDir: string) => string | null;
}

export interface HardV2TaskSpec {
  id: string;
  step: number;
  title: string;
  moduleDir: string;
  targetPaths: readonly string[];
  prompt: string;
  forbiddenPaths: readonly string[];
  extraInvariantChecks?: readonly ExtraInvariantCheckV2[];
  hiddenTestCode: string;
}

export interface HardV2VerificationResult {
  passed: boolean;
  cumulativePassed: boolean;
  taskLocalPassed: boolean;
  violations: string[];
  localViolations: string[];
  failedInvariants: string[];
  localFailedInvariants: string[];
  hiddenTestsPassed: number;
  hiddenTestsFailed: number;
  localHiddenTestsPassed: number;
  localHiddenTestsFailed: number;
}
