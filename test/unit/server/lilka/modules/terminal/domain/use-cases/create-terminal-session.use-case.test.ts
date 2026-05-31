import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException } from '@nestjs/common';
import { CreateTerminalSessionUseCase } from '@/server/lilka/terminal/domain/use-cases/create-terminal-session.use-case';

describe('CreateTerminalSessionUseCase', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'lilka-terminal-cwd-'));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('delegates to terminalSessionService.create after validating cwd', async () => {
    const session = {
      id: 's-1',
      pid: 123,
      cols: 80,
      rows: 24,
      cwd: tempDir,
      createdAt: new Date(),
    };
    const service = { create: mock().mockReturnValue(session) };
    const fileValidationService = { validatePath: mock().mockResolvedValue(tempDir) };
    const useCase = new CreateTerminalSessionUseCase(
      service as any,
      fileValidationService as any,
      { info: () => {}, debug: () => {}, warn: () => {}, error: () => {} } as any,
    );

    const result = await useCase.execute({ cols: 80, rows: 24, cwd: '/tmp' });

    expect(fileValidationService.validatePath).toHaveBeenCalledWith('/tmp');
    expect(service.create).toHaveBeenCalledWith({ cols: 80, rows: 24, cwd: tempDir });
    expect(result).toBe(session);
  });

  it('throws BadRequestException when cwd is empty', async () => {
    const service = { create: mock() };
    const fileValidationService = { validatePath: mock() };
    const useCase = new CreateTerminalSessionUseCase(
      service as any,
      fileValidationService as any,
      { info: () => {}, debug: () => {}, warn: () => {}, error: () => {} } as any,
    );

    await expect(useCase.execute({ cols: 80, rows: 24, cwd: '  ' })).rejects.toThrow(BadRequestException);
    expect(fileValidationService.validatePath).not.toHaveBeenCalled();
    expect(service.create).not.toHaveBeenCalled();
  });

  it('propagates validation errors from FileValidationService', async () => {
    const service = { create: mock() };
    const fileValidationService = {
      validatePath: mock().mockRejectedValue(new BadRequestException('Invalid path')),
    };
    const useCase = new CreateTerminalSessionUseCase(
      service as any,
      fileValidationService as any,
      { info: () => {}, debug: () => {}, warn: () => {}, error: () => {} } as any,
    );

    await expect(useCase.execute({ cols: 80, rows: 24, cwd: '/missing/path' })).rejects.toThrow(BadRequestException);
    expect(service.create).not.toHaveBeenCalled();
  });

});
