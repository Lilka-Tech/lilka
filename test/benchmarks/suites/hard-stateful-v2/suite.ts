import { PROTECTED_PATHS_V2, SEEDED_V2_FILES, seedHardV2BaseRepo } from './base-repo';
import { HARD_V2_TASKS_PART1 } from './tasks-part1';
import { HARD_V2_TASKS_PART2 } from './tasks-part2';
import { HARD_V2_TASKS_PART3 } from './tasks-part3';
import type { ExtraInvariantCheckV2, HardV2TaskSpec, HardV2VerificationResult } from './types';
import { verifyHardV2Task } from './verifier';

export type { ExtraInvariantCheckV2, HardV2TaskSpec, HardV2VerificationResult };
export { PROTECTED_PATHS_V2, SEEDED_V2_FILES, seedHardV2BaseRepo, verifyHardV2Task };

export const SUITE_ID = 'hard-stateful-v2';
export const HARD_V2_TASKS: HardV2TaskSpec[] = [...HARD_V2_TASKS_PART1, ...HARD_V2_TASKS_PART2, ...HARD_V2_TASKS_PART3];

// Standardized aliases consumed by test/benchmarks/adapters/multi-harness-runner.ts
export const HARD_TASKS = HARD_V2_TASKS;
export const PROTECTED_PATHS = PROTECTED_PATHS_V2;
export const seedHardBaseRepo = seedHardV2BaseRepo;
export const verifyHardTask = verifyHardV2Task;
