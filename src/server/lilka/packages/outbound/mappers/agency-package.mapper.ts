import { Injectable } from '@nestjs/common';
import { AgencyPackageMapperContract } from '../../domain/contracts/agency-package-mapper.contract';
import type { AgencyExportView, StepExportView } from '../../domain/types/export-views';
import type { PackageAgency, PackageStep } from '../../domain/types/package.types';

@Injectable()
export class AgencyPackageMapper extends AgencyPackageMapperContract {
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
      enableDirectChat: agency.enableDirectChat,
      steps: (agency.steps ?? []).map((step) => this.toPackageStep(step)),
    };
  }
}
