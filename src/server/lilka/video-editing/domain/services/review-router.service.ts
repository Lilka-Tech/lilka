import { Injectable } from '@nestjs/common';
import { type ReviewIssue, type ReviewResult, ReviewResultSchema } from '@/server/shared/schemas/video-editing.schema';

export type ReviewRepairTarget = 'edit' | 'visuals' | 'audio' | 'build';

export type ReviewRoutingDecision = {
  approved: boolean;
  targets: ReviewRepairTarget[];
  primaryTarget: ReviewRepairTarget | null;
  review: ReviewResult;
};

const SEVERITY_WEIGHT: Record<ReviewIssue['severity'], number> = {
  low: 1,
  medium: 2,
  high: 3,
};

const ISSUE_TO_TARGET: Record<ReviewIssue['type'], ReviewRepairTarget> = {
  edit: 'edit',
  visual: 'visuals',
  audio: 'audio',
  build: 'build',
};

@Injectable()
export class ReviewRouterService {
  route(reviewInput: ReviewResult, maxIterations = 3): ReviewRoutingDecision {
    const review = ReviewResultSchema.parse(reviewInput);

    if (review.approved) {
      return { approved: true, targets: [], primaryTarget: null, review };
    }

    const iteration = review.iteration ?? 1;
    if (iteration >= maxIterations) {
      return {
        approved: true,
        targets: [],
        primaryTarget: null,
        review: {
          ...review,
          approved: true,
          summary: `${review.summary ?? ''} Limite de iterações (${maxIterations}) atingido; entregando último render com issues pendentes.`.trim(),
        },
      };
    }

    const targets = this.collectTargets(review.issues);
    const primaryTarget = this.pickPrimaryTarget(review.issues);

    return {
      approved: false,
      targets,
      primaryTarget,
      review,
    };
  }

  collectTargets(issues: ReviewIssue[]): ReviewRepairTarget[] {
    const order: ReviewRepairTarget[] = ['edit', 'visuals', 'audio', 'build'];
    const present = new Set<ReviewRepairTarget>();
    for (const issue of issues) {
      present.add(ISSUE_TO_TARGET[issue.type]);
    }
    return order.filter((target) => present.has(target));
  }

  pickPrimaryTarget(issues: ReviewIssue[]): ReviewRepairTarget | null {
    if (issues.length === 0) return null;
    const ranked = [...issues].sort((left, right) => SEVERITY_WEIGHT[right.severity] - SEVERITY_WEIGHT[left.severity]);
    const topIssue = ranked[0];
    return topIssue ? ISSUE_TO_TARGET[topIssue.type] : null;
  }
}
