import { BadRequestException } from '@nestjs/common';

/** Convert the published manifest 1.0 linear format at the import boundary only. */
export function normalizeMarketplaceAgencyPackage(input: Record<string, unknown>): { packageJson: Record<string, unknown>; migration?: string } {
  const agency = input.agency as Record<string, unknown> | undefined;
  if (input.type !== 'agency' || input.manifestVersion !== '1.0' || !agency || !Array.isArray(agency.steps)) return { packageJson: input };
  const steps = agency.steps as Record<string, unknown>[];
  if (!steps.some((step) => step && Object.hasOwn(step, 'order'))) return { packageJson: input };
  const orders = new Set<unknown>();
  const names = new Set<unknown>();
  const invalid =
    Object.hasOwn(agency, 'entryStepRef') ||
    steps.some((step) => {
      if (
        !step ||
        !Number.isSafeInteger(step.order) ||
        Number(step.order) < 0 ||
        orders.has(step.order) ||
        typeof step.name !== 'string' ||
        !step.name.trim() ||
        names.has(step.name)
      )
        return true;
      orders.add(step.order);
      names.add(step.name);
      return (
        Object.hasOwn(step, 'nextStepRefs') ||
        Boolean(step.parentRef || step.returnToStepRef || step.subAgency) ||
        (step.parallelChildren !== undefined && (!Array.isArray(step.parallelChildren) || step.parallelChildren.length > 0)) ||
        (step.stepKind !== undefined && step.stepKind !== 'normal')
      );
    });
  if (invalid)
    throw new BadRequestException(
      'Ambiguous legacy package: publish explicit entryStepRef and nextStepRefs; conversion only accepts linear steps with unique order values.',
    );
  const sorted = [...steps].sort((a, b) => Number(a.order) - Number(b.order));
  return {
    migration: 'Legacy workflow converted to an explicit linear graph, preserving the published step order.',
    packageJson: {
      ...input,
      agency: {
        ...agency,
        entryStepRef: sorted[0].name,
        steps: sorted.map(({ order: _order, ...step }, index) => ({ ...step, nextStepRefs: index + 1 < sorted.length ? [sorted[index + 1].name] : [] })),
      },
    },
  };
}
