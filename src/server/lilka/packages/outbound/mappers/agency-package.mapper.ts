import { Injectable } from '@nestjs/common';
import type { PackageAgency, PackageStep } from '@/server/lilka/packages/domain/types/package.types';
import type { AgencyExportView, StepExportView } from '../../domain/contracts/package-resource.contract';

@Injectable()
export class AgencyPackageMapper {
  toPackageStep(step: StepExportView): PackageStep {
    return {
      name: step.name,
      description: step.description ?? null,
      order: step.order,
      isQualityGate: step.isQualityGate,
      maxRetries: step.maxRetries,
      numberOfReexecutions: step.numberOfReexecutions ?? null,
      returnToStepRef: step.returnToStep?.name ?? null,
      parentRef: step.parent?.name ?? null,
      agentRef: step.agent?.name ?? null,
      subAgency: step.subAgency ? this.toPackageAgency(step.subAgency) : null,
      parallelChildren: (step.parallelChildren ?? []).map((child) => this.toPackageStep(child)),
    };
  }

  toPackageAgency(agency: AgencyExportView): PackageAgency {
    return {
      name: agency.name,
      description: agency.description,
      outputFormat: agency.outputFormat as 'md' | 'txt' | 'json',
      steps: (agency.steps ?? []).map((step) => this.toPackageStep(step)),
    };
  }
}
