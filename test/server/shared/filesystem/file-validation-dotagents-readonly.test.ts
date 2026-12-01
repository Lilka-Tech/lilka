import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import * as path from 'node:path';
import type { PinoLogger } from 'nestjs-pino';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

const noopLogger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
} as unknown as PinoLogger;

describe('FileValidationService (D2 native read-only ~/.agents/ access)', () => {
  let projectDir: string;
  let outsideDir: string;
  let testDotAgentsFile: string;
  let createdDotAgentsDir = false;
  let service: FileValidationService;

  beforeAll(() => {
    const base = mkdtempSync(path.join(tmpdir(), 'lilka-d2-file-validation-'));
    projectDir = path.join(base, 'project');
    outsideDir = path.join(base, 'outside');
    mkdirSync(projectDir, { recursive: true });
    mkdirSync(outsideDir, { recursive: true });
    writeFileSync(path.join(projectDir, 'inside.txt'), 'ok', 'utf8');
    writeFileSync(path.join(outsideDir, 'secret.txt'), 'nope', 'utf8');

    const userDotAgentsDir = path.join(homedir(), '.agents', '.d2-test-probe');
    if (!existsSync(path.join(homedir(), '.agents'))) {
      createdDotAgentsDir = true;
    }
    mkdirSync(userDotAgentsDir, { recursive: true });
    testDotAgentsFile = path.join(userDotAgentsDir, 'memory-probe.md');
    writeFileSync(testDotAgentsFile, '# Probe\n', 'utf8');

    service = new FileValidationService(noopLogger);
  });

  afterAll(() => {
    rmSync(path.dirname(projectDir), { recursive: true, force: true });
    rmSync(path.dirname(testDotAgentsFile), { recursive: true, force: true });
    if (createdDotAgentsDir) {
      rmSync(path.join(homedir(), '.agents'), { recursive: true, force: true });
    }
  });

  test('allows read-only validatePath inside ~/.agents/ when projectRoot is set', async () => {
    const resolved = await service.validatePath(testDotAgentsFile, projectDir);
    expect(resolved.endsWith(path.join('.agents', '.d2-test-probe', 'memory-probe.md'))).toBe(true);
  });

  test('blocks validateWritablePath inside ~/.agents/ when projectRoot is set', async () => {
    await expect(service.validateWritablePath(testDotAgentsFile, projectDir)).rejects.toThrow(/escapes the workspace root|read-only|outside/i);
  });

  test('still blocks read-only validatePath for arbitrary paths outside projectRoot', async () => {
    await expect(service.validatePath(path.join(outsideDir, 'secret.txt'), projectDir)).rejects.toThrow();
  });

  test('allows both read and write inside projectRoot', async () => {
    const r = await service.validatePath(path.join(projectDir, 'inside.txt'), projectDir);
    const w = await service.validateWritablePath(path.join(projectDir, 'new-file.txt'), projectDir);
    expect(r.endsWith('inside.txt')).toBe(true);
    expect(w.endsWith('new-file.txt')).toBe(true);
  });
});
