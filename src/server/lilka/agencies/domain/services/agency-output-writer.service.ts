import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { AgencyEntity } from '../entities/agency.entity';

const TIMESTAMP_LENGTH = 19;
const NAME_MAX_LENGTH = 50;

@Injectable()
export class AgencyOutputWriterService {
  private readonly logger = new Logger(AgencyOutputWriterService.name);

  async writeOutputFile(agency: AgencyEntity, output: string): Promise<void> {
    if (!agency.outputPath) return;

    try {
      const resolvedDir = AgencyOutputWriterService.resolveOutputDirectory(agency.outputPath);
      await fs.mkdir(resolvedDir, { recursive: true });

      const ext = agency.outputFormat || 'md';
      const filename = AgencyOutputWriterService.buildOutputFilename(agency.name, ext);
      const filePath = path.join(resolvedDir, filename);

      await fs.writeFile(filePath, output, 'utf-8');
      this.logger.log(`Output written to ${filePath}`);
    } catch (err) {
      this.logger.error(
        `Failed to write output file for agency ${agency.id} (${agency.name}) at ${agency.outputPath}: ${err instanceof Error ? err.message : String(err)}`,
        err instanceof Error ? err.stack : undefined,
      );
      throw err;
    }
  }

  static resolveOutputDirectory(outputPath: string, homeDir = os.homedir()): string {
    return outputPath.startsWith('~')
      ? path.join(homeDir, outputPath.slice(1))
      : path.resolve(outputPath);
  }

  static buildOutputFilename(agencyName: string, extension: string, now = new Date()): string {
    const timestamp = now.toISOString().replace(/[:.]/g, '-').slice(0, TIMESTAMP_LENGTH);
    const safeName = agencyName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, NAME_MAX_LENGTH);
    return `${safeName}_${timestamp}.${extension}`;
  }
}
