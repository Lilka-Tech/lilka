import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { TranscriptionService } from '@/server/lilka/tools/application/services/transcription.service';
import { CreateRecordingUseCase } from '../../domain/use-cases/create-recording.use-case';
import { DeleteRecordingUseCase } from '../../domain/use-cases/delete-recording.use-case';
import { QueryRecordingsUseCase } from '../../domain/use-cases/query-recordings.use-case';
import {
  CreateRecordingInput,
  type CreateRecordingInputType,
  DeleteRecordingInput,
  type DeleteRecordingInputType,
  ListRecordingsInput,
  type ListRecordingsInputType,
  RecordingListResponseSchema,
  RecordingResponseSchema,
  RecordingSettingsInput,
  RecordingSettingsResponseSchema,
  RecordingTranscriptInput,
  RecordingTranscriptResponseSchema,
  recordingFilePath,
  SaveRecordingTranscriptInput,
  TranscribeRecordingResponseSchema,
  toRecordingResponse,
  UpdateRecordingSettingsInput,
} from '../dtos/recording.dto';

@Router()
export class RecordingRouter {
  constructor(
    private readonly queryRecordingsUseCase: QueryRecordingsUseCase,
    private readonly createRecordingUseCase: CreateRecordingUseCase,
    private readonly deleteRecordingUseCase: DeleteRecordingUseCase,
    private readonly transcription: TranscriptionService,
  ) {}

  @Query({ input: ListRecordingsInput, output: RecordingListResponseSchema })
  async listByProject(@Input() input: ListRecordingsInputType) {
    const recordings = await this.queryRecordingsUseCase.execute(input.projectId);
    return recordings.map(toRecordingResponse);
  }

  @Query({ input: RecordingTranscriptInput, output: RecordingTranscriptResponseSchema })
  async getTranscript(@Input() input: { id: string; projectId: string }) {
    const content = await readFile(recordingFilePath(input.projectId, `${input.id}.transcript.md`), 'utf8').catch(() => '');
    return { content };
  }

  @Mutation({ input: SaveRecordingTranscriptInput, output: RecordingTranscriptResponseSchema })
  async saveTranscript(@Input() input: { id: string; projectId: string; content: string }) {
    await writeFile(recordingFilePath(input.projectId, `${input.id}.transcript.md`), input.content, 'utf8');
    return { content: input.content };
  }

  @Query({ input: RecordingSettingsInput, output: RecordingSettingsResponseSchema })
  async getSettings(@Input() input: { projectId: string }) {
    const raw = await readFile(recordingSettingsPath(input.projectId), 'utf8').catch(() => null);
    const parsed = raw ? (JSON.parse(raw) as { autoTranscribe?: unknown }) : {};
    return {
      autoTranscribe: parsed.autoTranscribe === true,
      recordingsDir: recordingFilePath(input.projectId, '').replace(/\/?$/, ''),
    };
  }

  @Mutation({ input: UpdateRecordingSettingsInput, output: RecordingSettingsResponseSchema })
  async updateSettings(@Input() input: { projectId: string; autoTranscribe: boolean }) {
    await writeFile(recordingSettingsPath(input.projectId), JSON.stringify({ autoTranscribe: input.autoTranscribe }), 'utf8');
    return this.getSettings({ projectId: input.projectId });
  }

  @Mutation({ input: RecordingTranscriptInput, output: TranscribeRecordingResponseSchema })
  async transcribeRecording(@Input() input: { id: string; projectId: string }) {
    const recording = await this.queryRecordingsUseCase.execute(input.projectId).then((items) => items.find((item) => item.id === input.id));
    if (!recording) throw new NotFoundException('Recording not found');
    try {
      const result = await this.transcription.transcribeVideo({ path: recordingFilePath(input.projectId, recording.filename) });
      await writeFile(recordingFilePath(input.projectId, `${input.id}.transcript.md`), result.transcript ?? '', 'utf8');
      return { status: 'completed', error: null };
    } catch (error) {
      return { status: 'failed', error: error instanceof Error ? error.message : String(error) };
    }
  }

  @Mutation({ input: CreateRecordingInput, output: RecordingResponseSchema })
  async createRecording(@Input() input: CreateRecordingInputType) {
    try {
      return toRecordingResponse(await this.createRecordingUseCase.execute(input));
    } catch (error) {
      throwRecordingError(error);
    }
  }

  @Mutation({ input: DeleteRecordingInput, output: RecordingResponseSchema })
  async deleteRecording(@Input() input: DeleteRecordingInputType) {
    try {
      return toRecordingResponse(await this.deleteRecordingUseCase.execute(input.id, input.projectId));
    } catch (error) {
      throwRecordingError(error);
    }
  }
}

function recordingSettingsPath(projectId: string): string {
  return join(recordingFilePath(projectId, ''), 'settings.json');
}

function throwRecordingError(error: unknown): never {
  if (error instanceof BadRequestException) throw new TRPCError({ code: 'BAD_REQUEST', message: error.message, cause: error });
  if (error instanceof ForbiddenException) throw new TRPCError({ code: 'FORBIDDEN', message: error.message, cause: error });
  if (error instanceof NotFoundException) throw new TRPCError({ code: 'NOT_FOUND', message: error.message, cause: error });
  throw error;
}
