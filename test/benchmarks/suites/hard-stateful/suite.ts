import { PROTECTED_PATHS, seedHardBaseRepo } from './base-repo';
import { HARD_TASKS_PART1 } from './tasks-part1';
import { HARD_TASKS_PART2 } from './tasks-part2';
import type { ExtraInvariantCheck, HardTaskSpec, HardVerificationResult } from './types';
import { verifyHardTask } from './verifier';

export type { ExtraInvariantCheck, HardTaskSpec, HardVerificationResult };
export { PROTECTED_PATHS, seedHardBaseRepo, verifyHardTask };

export const HARD_TASKS: HardTaskSpec[] = [...HARD_TASKS_PART1, ...HARD_TASKS_PART2];
