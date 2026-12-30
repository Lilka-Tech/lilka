import type { EvalSignalService } from '../services/eval-signal.service';

/** Curation schedules independent learning without importing its implementation. */
export const EVAL_SIGNAL_EXECUTOR = Symbol('EvalSignalExecutor');
export type EvalSignalExecutor = Pick<EvalSignalService, 'resources' | 'drain'>;
