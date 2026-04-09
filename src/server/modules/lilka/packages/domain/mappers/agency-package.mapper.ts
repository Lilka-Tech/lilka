import type { AgencyEntity } from '@/server/modules/lilka/agencies/domain/entities/agency.entity';
import type { StepEntity } from '@/server/modules/lilka/steps/domain/entities/step.entity';
import type { PackageAgency, PackageStep } from '../types/package.types';

export function toPackageStep(entity: StepEntity): PackageStep {
  return {
    name: entity.name,
    description: entity.description ?? null,
    order: entity.order,
    isQualityGate: entity.isQualityGate,
    maxRetries: entity.maxRetries,
    numberOfReexecutions: entity.numberOfReexecutions ?? null,
    returnToStepRef: entity.returnToStep?.name ?? null,
    parentRef: entity.parent?.name ?? null,
    agentRef: entity.agent?.name ?? null,
    subAgency: entity.subAgency ? toPackageAgency(entity.subAgency) : null,
    parallelChildren: (entity.parallelChildren ?? []).map(toPackageStep),
  };
}

export function toPackageAgency(entity: AgencyEntity): PackageAgency {
  return {
    name: entity.name,
    description: entity.description,
    outputFormat: entity.outputFormat as 'md' | 'txt' | 'json',
    enableDirectChat: entity.enableDirectChat,
    steps: (entity.steps ?? []).map(toPackageStep),
  };
}
