import type { LearningSignalService } from '../services/learning-signal.service';

/** Curation schedules independent learning without importing its implementation. */
export const LEARNING_SIGNAL_EXECUTOR = Symbol('LearningSignalExecutor');
export type LearningSignalExecutor = Pick<LearningSignalService, 'resources' | 'drain'>;
