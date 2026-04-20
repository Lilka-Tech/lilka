import { Injectable } from '@nestjs/common';
import type { AgencyVersionEntity } from '../entities/agency-version.entity';

@Injectable()
export class VersionLabelService {
  private readonly labelPattern = /^v(\d+)\.(\d+)$/i;

  generateNext(existing: AgencyVersionEntity[]): string {
    if (existing.length === 0) return 'v1.0';
    let maxMajor = 1;
    let maxMinor = -1;
    for (const item of existing) {
      const match = this.labelPattern.exec(item.versionLabel);
      if (!match) continue;
      const major = Number(match[1]);
      const minor = Number(match[2]);
      if (major > maxMajor || (major === maxMajor && minor > maxMinor)) {
        maxMajor = major;
        maxMinor = minor;
      }
    }
    if (maxMinor < 0) return `v${maxMajor}.0`;
    return `v${maxMajor}.${maxMinor + 1}`;
  }
}
