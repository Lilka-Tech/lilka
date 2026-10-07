import type { CreateImprovementProposalUseCase } from '../use-cases/create-improvement-proposal.use-case';

/** Stable injection boundary: applying a proposal must not import its creator. */
export const IMPROVEMENT_PROPOSAL_CREATOR = Symbol('ImprovementProposalCreator');
export type ImprovementProposalCreator = Pick<CreateImprovementProposalUseCase, 'execute' | 'applyAutomaticPolicy'>;
