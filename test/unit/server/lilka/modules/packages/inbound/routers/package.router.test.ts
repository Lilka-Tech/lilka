// test/unit/server/packages/inbound/routers/package.router.test.ts
import { describe, expect, it } from 'bun:test';
import { PackageFormatter } from '@/server/lilka/packages/inbound/formatters/package.formatter';
import { PackageRouter } from '@/server/lilka/packages/inbound/routers/package.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const formatter = new PackageFormatter();

describe('PackageRouter', () => {
  it('delegates exportAgency to export-agency use-case', async () => {
    const mockPackage = { version: '1.0', type: 'agency' };
    const router = new PackageRouter(
      createPinoLoggerMock() as any,
      { execute: async () => mockPackage } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      formatter,
    );
    const result = await router.exportAgency('agency-1');
    expect(result).toEqual(mockPackage as any);
  });

  it('delegates exportAgent to export-agent use-case', async () => {
    const mockPackage = { version: '1.0', type: 'agent' };
    const router = new PackageRouter(
      createPinoLoggerMock() as any,
      {} as any,
      { execute: async () => mockPackage } as any,
      {} as any,
      {} as any,
      {} as any,
      formatter,
    );
    const result = await router.exportAgent('agent-1');
    expect(result).toEqual(mockPackage as any);
  });

  it('delegates exportSkill to export-skill use-case', async () => {
    const mockPackage = { version: '1.0', type: 'skill' };
    const router = new PackageRouter(
      createPinoLoggerMock() as any,
      {} as any,
      {} as any,
      { execute: async () => mockPackage } as any,
      {} as any,
      {} as any,
      formatter,
    );
    const result = await router.exportSkill('skill-1');
    expect(result).toEqual(mockPackage as any);
  });

  it('delegates importPackage to import-package use-case', async () => {
    const mockResult = { createdIds: { skills: ['s1'] }, warnings: [] };
    const router = new PackageRouter(
      createPinoLoggerMock() as any,
      {} as any,
      {} as any,
      {} as any,
      { execute: async () => mockResult } as any,
      {} as any,
      formatter,
    );
    const result = await router.importPackage({} as any);
    expect(result).toEqual(formatter.toPackageImportResponse(mockResult));
  });

  it('delegates validatePackage to validator service', async () => {
    const mockResult = { valid: true, compatible: true, errors: [], warnings: [] };
    const router = new PackageRouter(
      createPinoLoggerMock() as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { validate: async () => mockResult } as any,
      formatter,
    );
    const result = await router.validatePackage({} as any);
    expect(result).toEqual(formatter.toPackageValidateResponse(mockResult));
  });
});
