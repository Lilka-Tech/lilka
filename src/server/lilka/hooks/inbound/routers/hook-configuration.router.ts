import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import {
  HookDefinitionListSchema,
  HookDefinitionResponseSchema,
  HookExecutionInputSchema,
  HookExecutionPageSchema,
  HookIdInputSchema,
  HookMigrationDiagnosticsInputSchema,
  HookMigrationDiagnosticsSchema,
  HookMutationInputSchema,
  HookOwnerInputSchema,
  HookPreviewInputSchema,
  HookPreviewResponseSchema,
  HookValidationResponseSchema,
} from '../dtos/hook-configuration.dto';
import { HookConfigurationService } from '../hook-configuration.service';

@Router()
export class HookConfigurationRouter {
  constructor(private readonly hooks: HookConfigurationService) {}

  @Query({ input: HookOwnerInputSchema, output: HookDefinitionListSchema })
  listHooks(@Input() input: z.infer<typeof HookOwnerInputSchema>) {
    return this.hooks.list(input.actor.userId, input.owner).catch(throwHookError);
  }

  @Mutation({ input: HookMutationInputSchema, output: HookValidationResponseSchema })
  validateHookDraft(@Input() input: z.infer<typeof HookMutationInputSchema>) {
    return this.hooks.validate(input.draft);
  }

  @Mutation({ input: HookMutationInputSchema, output: HookDefinitionResponseSchema })
  createHook(@Input() input: z.infer<typeof HookMutationInputSchema>) {
    return this.hooks.create(input.actor.userId, input.draft).catch(throwHookError);
  }

  @Mutation({ input: HookMutationInputSchema, output: HookDefinitionResponseSchema })
  updateHook(@Input() input: z.infer<typeof HookMutationInputSchema>) {
    if (!input.expectedRevision || !input.id) throw new TRPCError({ code: 'BAD_REQUEST', message: 'HOOK_ID_AND_REVISION_REQUIRED' });
    return this.hooks.update(input.actor.userId, input.id, input.expectedRevision, input.draft).catch(throwHookError);
  }

  @Mutation({ input: HookIdInputSchema })
  deleteHook(@Input() input: z.infer<typeof HookIdInputSchema>) {
    if (!input.expectedRevision) throw new TRPCError({ code: 'BAD_REQUEST', message: 'HOOK_REVISION_REQUIRED' });
    return this.hooks.delete(input.actor.userId, input.id, input.expectedRevision).catch(throwHookError);
  }

  @Query({ input: HookPreviewInputSchema, output: HookPreviewResponseSchema })
  previewEffectiveHooks(@Input() input: z.infer<typeof HookPreviewInputSchema>) {
    return this.hooks.preview(input.actor.userId, input).catch(throwHookError);
  }

  @Query({ input: HookExecutionInputSchema, output: HookExecutionPageSchema })
  inspectHookExecutions(@Input() input: z.infer<typeof HookExecutionInputSchema>) {
    return this.hooks.executions(input.actor.userId, input.projectId, input.cursor, input.limit).catch(throwHookError);
  }

  @Query({ input: HookMigrationDiagnosticsInputSchema, output: HookMigrationDiagnosticsSchema })
  hookMigrationDiagnostics(@Input() input: z.infer<typeof HookMigrationDiagnosticsInputSchema>) {
    return this.hooks.diagnostics(input.actor.userId, input.owner).catch(throwHookError);
  }
}

function throwHookError(error: unknown): never {
  if (error instanceof BadRequestException) throw new TRPCError({ code: 'BAD_REQUEST', message: error.message, cause: error });
  if (error instanceof ConflictException) throw new TRPCError({ code: 'CONFLICT', message: error.message, cause: error });
  if (error instanceof ForbiddenException) throw new TRPCError({ code: 'FORBIDDEN', message: error.message, cause: error });
  if (error instanceof NotFoundException) throw new TRPCError({ code: 'NOT_FOUND', message: error.message, cause: error });
  throw error;
}
