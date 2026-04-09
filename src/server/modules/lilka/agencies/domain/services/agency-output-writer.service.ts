import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { AgencyEntity } from '../entities/agency.entity';

export function resolveAgencyOutputDirectory(outputPath: string, homeDir = os.homedir()): string {
  return outputPath.startsWith('~')
    ? path.join(homeDir, outputPath.slice(1))
    : path.resolve(outputPath);
}

export function buildAgencyOutputFilename(
  agencyName: string,
  extension: string,
  now = new Date(),
): string {
  const timestamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const safeName = agencyName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50);
  return `${safeName}_${timestamp}.${extension}`;
}

@Injectable()
export class AgencyOutputWriterService {
  private readonly logger = new Logger(AgencyOutputWriterService.name);

  async writeOutputFile(agency: AgencyEntity, output: string): Promise<void> {
    if (!agency.outputPath) return;

    try {
      const resolvedDir = resolveAgencyOutputDirectory(agency.outputPath);
      await fs.mkdir(resolvedDir, { recursive: true });

      const ext = agency.outputFormat || 'md';
      const filename = buildAgencyOutputFilename(agency.name, ext);
      const filePath = path.join(resolvedDir, filename);

      await fs.writeFile(filePath, output, 'utf-8');
      this.logger.log(`Output written to ${filePath}`);
    } catch (err) {
      this.logger.error(`Failed to write output file: ${err}`);
    }
  }
}
