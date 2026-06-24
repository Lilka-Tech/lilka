import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { PromptEntity } from './domain/entities/prompt.entity';
import { PromptVersionEntity } from './domain/entities/prompt-version.entity';
import { PromptRepository } from './domain/repositories/prompt.repository';
import { PromptVersionRepository } from './domain/repositories/prompt-version.repository';
import { ActivatePromptVersionUseCase } from './domain/use-cases/activate-prompt-version.use-case';
import { CreatePromptUseCase } from './domain/use-cases/create-prompt.use-case';
import { CreatePromptVersionUseCase } from './domain/use-cases/create-prompt-version.use-case';
import { DeletePromptUseCase } from './domain/use-cases/delete-prompt.use-case';
import { ListPromptVersionsUseCase } from './domain/use-cases/list-prompt-versions.use-case';
import { QueryPromptsUseCase } from './domain/use-cases/query-prompts.use-case';
import { UpdatePromptUseCase } from './domain/use-cases/update-prompt.use-case';
import { PromptRouter } from './inbound/routers/prompt.router';
import { PromptAdapter } from './outbound/adapters/prompt.adapter';
import { PromptVersionAdapter } from './outbound/adapters/prompt-version.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([PromptEntity, PromptVersionEntity]), GlobalModule],
  providers: [
    PromptRouter,
    PromptAdapter,
    PromptVersionAdapter,
    { provide: PromptRepository, useExisting: PromptAdapter },
    { provide: PromptVersionRepository, useExisting: PromptVersionAdapter },
    CreatePromptUseCase,
    UpdatePromptUseCase,
    DeletePromptUseCase,
    QueryPromptsUseCase,
    CreatePromptVersionUseCase,
    ActivatePromptVersionUseCase,
    ListPromptVersionsUseCase,
  ],
  exports: [PromptRouter, PromptRepository, PromptVersionRepository, QueryPromptsUseCase],
})
export class PromptsModule {}
