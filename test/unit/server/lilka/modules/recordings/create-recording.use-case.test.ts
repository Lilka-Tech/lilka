import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import * as crypto from 'node:crypto';
import * as fsFromNode from 'node:fs';
import * as fs from 'node:fs/promises';
import { Readable } from 'node:stream';
import * as streamPromises from 'node:stream/promises';
import { CreateRecordingUseCase } from '@/server/lilka/recordings/domain/use-cases/create-recording.use-case';
import type { CreateRecordingInputType } from '@/server/lilka/recordings/inbound/dtos/recording.dto';

describe('CreateRecordingUseCase', () => {
  const mockCreate = mock();
  const mockFindById = mock();
  const mockFindByProjectId = mock();
  const mockDeleteById = mock();
  const mockFire = mock(async () => {});

  let useCase: CreateRecordingUseCase;
  let mkdirSpy: ReturnType<typeof spyOn>;
  let writeFileSpy: ReturnType<typeof spyOn>;
  let statSpy: ReturnType<typeof spyOn>;
  let unlinkSpy: ReturnType<typeof spyOn>;
  let createWriteStreamSpy: ReturnType<typeof spyOn>;
  let pipelineSpy: ReturnType<typeof spyOn>;
  let uuidSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    mockCreate.mockClear();
    mockFindById.mockClear();
    mockFindByProjectId.mockClear();
    mockDeleteById.mockClear();
    mockFire.mockClear();

    const mockRepo = {
      create: mockCreate,
      findByProjectId: mockFindByProjectId,
      deleteById: mockDeleteById,
    } as any;

    const mockProjectRepo = {
      findById: mockFindById,
    } as any;

    const mockFireUseCase = { execute: mockFire } as any;

    useCase = new CreateRecordingUseCase(mockRepo, mockProjectRepo, mockFireUseCase);

    mkdirSpy = spyOn(fs, 'mkdir').mockResolvedValue(undefined);
    writeFileSpy = spyOn(fs, 'writeFile').mockResolvedValue(undefined);
    statSpy = spyOn(fs, 'stat').mockResolvedValue({ size: 12345 } as any);
    unlinkSpy = spyOn(fs, 'unlink').mockResolvedValue(undefined);
    createWriteStreamSpy = spyOn(fsFromNode, 'createWriteStream').mockReturnValue({} as any);
    pipelineSpy = spyOn(streamPromises, 'pipeline').mockResolvedValue(undefined as any);
    uuidSpy = spyOn(crypto, 'randomUUID').mockReturnValue('fixed-uuid');
  });

  afterEach(() => {
    mkdirSpy.mockRestore();
    writeFileSpy.mockRestore();
    statSpy.mockRestore();
    unlinkSpy.mockRestore();
    createWriteStreamSpy.mockRestore();
    pipelineSpy.mockRestore();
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
    mockFindById.mockResolvedValue(null); // No TTL/no project found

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

  test('should save stream and create recording in repository using executeWithStream', async () => {
    const projectId = '00000000-0000-0000-0000-000000000001';
    const name = 'Stream Recording';
    const durationMs = 5000;
    const sources = [{ type: 'display' as const, label: 'Screen' }];
    const fakeStream = new Readable();

    const expected = { id: 'rec-stream', projectId, name, filename: 'fixed-uuid.webm', fileSize: 12345, durationMs, sources };
    mockCreate.mockResolvedValue(expected);
    mockFindById.mockResolvedValue(null);

    const result = await useCase.executeWithStream(projectId, name, durationMs, sources, fakeStream);

    expect(createWriteStreamSpy).toHaveBeenCalledTimes(1);
    expect(pipelineSpy).toHaveBeenCalledTimes(1);
    expect(mockCreate).toHaveBeenCalledTimes(1);
    const callArg = mockCreate.mock.calls[0][0];
    expect(callArg.fileSize).toBe(12345);
    expect(result).toEqual(expected);
  });

  test('should cleanup expired recordings based on project TTL settings', async () => {
    const projectId = '00000000-0000-0000-0000-000000000001';
    const name = 'TTL Test';
    const durationMs = 5000;
    const fakeStream = new Readable();

    // Mock project with 7 days TTL
    mockFindById.mockResolvedValue({ id: projectId, recordingsTtlDays: 7 });

    const now = Date.now();
    const expiredDate = new Date(now - 8 * 24 * 60 * 60 * 1000); // 8 days ago (expired)
    const validDate = new Date(now - 4 * 24 * 60 * 60 * 1000); // 4 days ago (valid)

    const recordings = [
      { id: 'rec-expired', projectId, filename: 'expired.webm', createdAt: expiredDate },
      { id: 'rec-valid', projectId, filename: 'valid.webm', createdAt: validDate },
    ];
    mockFindByProjectId.mockResolvedValue(recordings);
    mockCreate.mockResolvedValue({ id: 'rec-new', projectId, filename: 'fixed-uuid.webm', fileSize: 12345 });

    await useCase.executeWithStream(projectId, name, durationMs, null, fakeStream);

    // Should find the project and check recordings
    expect(mockFindById).toHaveBeenCalledWith(projectId);
    expect(mockFindByProjectId).toHaveBeenCalledWith(projectId);

    // Should delete only the expired recording
    expect(mockDeleteById).toHaveBeenCalledTimes(1);
    expect(mockDeleteById).toHaveBeenCalledWith('rec-expired');
    expect(unlinkSpy).toHaveBeenCalledTimes(1);
  });
});
