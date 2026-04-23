import { Injectable } from '@nestjs/common';
import type { DiffAgencyVersionsResponse } from '../dtos/agency-version.dto';
import type { SnapshotData, StepSnapshotData } from '../dtos/agency-version.dto';

@Injectable()
export class SnapshotDiffService {
  diff(from: SnapshotData, to: SnapshotData): DiffAgencyVersionsResponse {
    const fromSteps = new Map(from.steps.map((s) => [s.name, s]));
    const toSteps = new Map(to.steps.map((s) => [s.name, s]));

    const additions: StepSnapshotData[] = [];
    const removals: StepSnapshotData[] = [];
    const modifications: DiffAgencyVersionsResponse['modifications'] = [];

    for (const [name, step] of toSteps) {
      if (!fromSteps.has(name)) additions.push(step);
    }
    for (const [name, step] of fromSteps) {
      if (!toSteps.has(name)) removals.push(step);
    }
    for (const [name, fromStep] of fromSteps) {
      const toStep = toSteps.get(name);
      if (!toStep) continue;
      const changes = this.compareSteps(fromStep, toStep);
      if (changes.length > 0) modifications.push({ name, changes });
    }

    const metadataChanges = this.compareMetadata(from, to);

    return { additions, removals, modifications, metadataChanges };
  }

  private compareSteps(a: StepSnapshotData, b: StepSnapshotData) {
    const fields: (keyof StepSnapshotData)[] = [
      'description',
      'order',
      'agentId',
      'subAgencyId',
      'parentStepName',
      'returnToStepName',
      'isQualityGate',
      'maxRetries',
      'numberOfReexecutions',
    ];
    const changes: { field: string; from: string; to: string }[] = [];
    for (const field of fields) {
      const fromVal = this.stringify(a[field]);
      const toVal = this.stringify(b[field]);
      if (fromVal !== toVal) changes.push({ field: field as string, from: fromVal, to: toVal });
    }
    return changes;
  }

  private compareMetadata(a: SnapshotData, b: SnapshotData) {
    const fields: (keyof SnapshotData)[] = ['name', 'description', 'outputPath', 'outputFormat', 'enableDirectChat'];
    const out: { field: string; from: string; to: string }[] = [];
    for (const field of fields) {
      const fromVal = this.stringify(a[field]);
      const toVal = this.stringify(b[field]);
      if (fromVal !== toVal) out.push({ field: field as string, from: fromVal, to: toVal });
    }
    return out;
  }

  private stringify(value: unknown): string {
    if (value === null || value === undefined) return '';
    return String(value);
  }
}
