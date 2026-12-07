import type { SnapshotArtifact } from './cloud-manifest';
import type { ValidationReport, ValidationStatus } from './cloud-models';

export interface PackageValidationResult {
  status: ValidationStatus;
  report: ValidationReport;
}

export class CloudPackageValidator {
  constructor(private readonly maxBytes = 5 * 1024 * 1024) {}
  validate(artifact: SnapshotArtifact): PackageValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];
    const inventory = Object.keys(artifact.snapshot.dependencies).sort();
    const bytes = Buffer.byteLength(artifact.canonicalJson);
    if (bytes > this.maxBytes) errors.push(`snapshot exceeds ${this.maxBytes} bytes`);
    if (artifact.snapshot.manifest.target.kind === 'agency' && !artifact.snapshot.bundle) {
      errors.push('agency artifacts must include a harness bundle reference');
    }
    const serialized = artifact.canonicalJson.toLowerCase();
    if (/\b(postinstall|preinstall|install)\b/.test(serialized)) errors.push('lifecycle scripts are not supported in cloud artifacts');
    if (/\.(exe|dylib|so|dll)"/.test(serialized)) errors.push('native binary is not supported');
    if ((artifact.snapshot.manifest.network?.allowHosts.length ?? 0) > 0) warnings.push('artifact requests outbound network access');
    const packages = inventory.map((id) => ({ id, kind: String(artifact.snapshot.dependencies[id]?.kind ?? 'unknown') }));
    return {
      status: errors.length ? 'rejected' : 'approved',
      report: { errors, warnings, inventory, checkedAt: new Date().toISOString(), sbom: { format: 'spdx-lite', packages } },
    };
  }
}
