import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs/promises';
import { CreateRecordingUseCase } from '@/server/lilka/recordings/domain/use-cases/create-recording.use-case';
import type { CreateRecordingInputType } from '@/server/lilka/recordings/inbound/dtos/recording.dto';

describe('CreateRecordingUseCase', () => {
  const mockCreate = mock();
  let useCase: CreateRecordingUseCase;
  let mkdirSpy: ReturnType<typeof spyOn>;
  let writeFileSpy: ReturnType<typeof spyOn>;
  let uuidSpy: ReturnType<typeof spyOn>;

  const mockFire = mock(async () => {});

  beforeEach(() => {
    mockCreate.mockClear();
    mockFire.mockClear();
    const mockRepo = { create: mockCreate } as any;
    const mockFireUseCase = { execute: mockFire } as any;
    useCase = new CreateRecordingUseCase(mockRepo, mockFireUseCase);
    mkdirSpy = spyOn(fs, 'mkdir').mockResolvedValue(undefined);
    writeFileSpy = spyOn(fs, 'writeFile').mockResolvedValue(undefined);
    uuidSpy = spyOn(crypto, 'randomUUID').mockReturnValue('fixed-uuid');
  });

  afterEach(() => {
    mkdirSpy.mockRestore();
    writeFileSpy.mockRestore();
    uuidSpy.mockRestore();
  });

  test('should save file and create recording in repository', async () => {
    const input: CreateRecordingInputType = {
      projectId: '00000000-0000-0000-0000-000000000001',
      name: 'Test',
      durationMs: 3000,
      data: Buffer.from('hello').toString('base64'),
    };

    const expected = { id: 'rec-1', ...input, filename: 'fixed-uuid.webm', fileSize: 5 };
    mockCreate.mockResolvedValue(expected);

    const result = await useCase.execute(input);

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const callArg = mockCreate.mock.calls[0][0];
    expect(callArg.projectId).toBe(input.projectId);
    expect(callArg.name).toBe('Test');
    expect(callArg.filename).toBe('fixed-uuid.webm');
    expect(callArg.fileSize).toBe(5);
    expect(callArg.durationMs).toBe(3000);
    expect(result).toEqual(expected);
  });
});
