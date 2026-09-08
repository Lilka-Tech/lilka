import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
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
  toRecordingResponse,
} from '../dtos/recording.dto';

@Router()
export class RecordingRouter {
  constructor(
    private readonly queryRecordingsUseCase: QueryRecordingsUseCase,
    private readonly createRecordingUseCase: CreateRecordingUseCase,
    private readonly deleteRecordingUseCase: DeleteRecordingUseCase,
  ) {}

  @Query({ input: ListRecordingsInput, output: RecordingListResponseSchema })
  async listByProject(@Input() input: ListRecordingsInputType) {
    const recordings = await this.queryRecordingsUseCase.execute(input.projectId);
    return recordings.map(toRecordingResponse);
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

function throwRecordingError(error: unknown): never {
  if (error instanceof BadRequestException) throw new TRPCError({ code: 'BAD_REQUEST', message: error.message, cause: error });
  if (error instanceof ForbiddenException) throw new TRPCError({ code: 'FORBIDDEN', message: error.message, cause: error });
  if (error instanceof NotFoundException) throw new TRPCError({ code: 'NOT_FOUND', message: error.message, cause: error });
  throw error;
}
