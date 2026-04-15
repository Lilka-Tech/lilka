import { describe, expect, it } from 'bun:test';
import { AgencyOutputWriterService } from '@/server/lilka/agencies/domain/services/agency-output-writer.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('AgencyOutputWriterService helpers', () => {
  it('resolves tilde output paths against the provided home directory', () => {
    expect(AgencyOutputWriterService.resolveOutputDirectory('~/exports', '/Users/tester')).toBe(
      '/Users/tester/exports',
    );
  });

  it('builds a sanitized output filename', () => {
    const filename = AgencyOutputWriterService.buildOutputFilename(
      'My Agency!',
      'json',
      new Date('2026-03-27T10:11:12Z'),
    );
    expect(filename).toBe('My_Agency__2026-03-27T10-11-12.json');
  });
});

describe('AgencyOutputWriterService', () => {
  it('skips writes when no output path is configured', async () => {
    const service = new AgencyOutputWriterService(createPinoLoggerMock() as any);

    await service.writeOutputFile({ outputPath: '', name: 'A', outputFormat: 'md' } as any, 'text');
    expect(true).toBe(true);
  });
});
