// test/unit/server/packages/inbound/routers/package.router.test.ts
import { describe, expect, it } from 'bun:test';
import { PackageRouter } from '@/server/lilka/packages/inbound/routers/package.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('PackageRouter', () => {
  it('delegates exportAgency to export-agency use-case', async () => {
    const mockPackage = { version: '1.0', type: 'agency' as any };
    const router = new PackageRouter(
      createPinoLoggerMock() as any,
      { execute: async () => mockPackage } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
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
      {} as any,
    );
    const result = await router.exportAgent('agent-1');
    expect(result).toEqual(mockPackage as any);
  });

  it('delegates exportMcp to export-mcp use-case', async () => {
    const mockPackage = { version: '1.0', type: 'mcp' };
    const router = new PackageRouter(
      createPinoLoggerMock() as any,
      {} as any,
      {} as any,
      {} as any,
      { execute: async () => mockPackage } as any,
      {} as any,
      {} as any,
    );
    const result = await router.exportMcp('mcp-1');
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
      {} as any,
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
      {} as any,
      { execute: async () => mockResult } as any,
      {} as any,
    );
    const result = await router.importPackage({} as any);
    expect(result).toEqual(mockResult);
  });

  it('delegates validatePackage to validator service', async () => {
    const mockResult = { valid: true, compatible: true, errors: [], warnings: [] };
    const router = new PackageRouter(
      createPinoLoggerMock() as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { validate: async () => mockResult } as any,
    );
    const result = await router.validatePackage({} as any);
    expect(result).toEqual(mockResult);
  });
});
