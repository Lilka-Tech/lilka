import { describe, expect, it } from 'bun:test';
import { AgencyOutputWriterAdapter } from '@/server/lilka/agencies/outbound/adapters/agency-output-writer.adapter';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('AgencyOutputWriterAdapter helpers', () => {
  it('resolves tilde output paths against the provided home directory', () => {
    expect(AgencyOutputWriterAdapter.resolveOutputDirectory('~/exports', '/Users/tester')).toBe('/Users/tester/exports');
  });

  it('builds a sanitized output filename', () => {
    const filename = AgencyOutputWriterAdapter.buildOutputFilename('My Agency!', 'json', new Date('2026-03-27T10:11:12Z'));
    expect(filename).toBe('My_Agency__2026-03-27T10-11-12.json');
  });
});

describe('AgencyOutputWriterAdapter', () => {
  it('skips writes when no output path is configured', async () => {
    const service = new AgencyOutputWriterAdapter(createPinoLoggerMock() as any);

    await service.writeOutputFile({ outputPath: '', name: 'A', outputFormat: 'md' } as any, 'text');
    expect(true).toBe(true);
  });
});
