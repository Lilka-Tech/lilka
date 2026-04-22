import type { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import type { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import type { PackageAgency, PackageStep } from '../../domain/types/package.types';

export class AgencyPackageMapper {
  static toPackageStep(entity: StepEntity): PackageStep {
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
      subAgency: entity.subAgency ? AgencyPackageMapper.toPackageAgency(entity.subAgency) : null,
      parallelChildren: (entity.parallelChildren ?? []).map((child) => AgencyPackageMapper.toPackageStep(child)),
    };
  }

  static toPackageAgency(entity: AgencyEntity): PackageAgency {
    return {
      name: entity.name,
      description: entity.description,
      outputFormat: entity.outputFormat as 'md' | 'txt' | 'json',
      enableDirectChat: entity.enableDirectChat,
      steps: (entity.steps ?? []).map((step) => AgencyPackageMapper.toPackageStep(step)),
    };
  }
}
