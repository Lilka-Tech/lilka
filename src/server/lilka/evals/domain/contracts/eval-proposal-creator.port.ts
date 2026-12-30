import type { CreateEvalProposalUseCase } from '../use-cases/create-eval-proposal.use-case';

/** Stable injection boundary: applying a proposal must not import its creator. */
export const EVAL_PROPOSAL_CREATOR = Symbol('EvalProposalCreator');
export type EvalProposalCreator = Pick<CreateEvalProposalUseCase, 'execute' | 'applyAutomaticPolicy'>;
