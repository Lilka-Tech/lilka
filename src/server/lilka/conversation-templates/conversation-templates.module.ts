import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConversationTemplateEntity } from './domain/entities/conversation-template.entity';
import { ConversationTemplateRepository } from './domain/repositories/conversation-template.repository';
import { CreateTemplateUseCase } from './domain/use-cases/create-template.use-case';
import { DeleteTemplateUseCase } from './domain/use-cases/delete-template.use-case';
import { QueryTemplatesByProjectUseCase } from './domain/use-cases/query-templates-by-project.use-case';
import { UpdateTemplateUseCase } from './domain/use-cases/update-template.use-case';
import { ConversationTemplateRouter } from './inbound/routers/conversation-template.router';

@Module({
  imports: [TypeOrmModule.forFeature([ConversationTemplateEntity])],
  providers: [
    ConversationTemplateRouter,
    ConversationTemplateRepository,
    CreateTemplateUseCase,
    QueryTemplatesByProjectUseCase,
    UpdateTemplateUseCase,
    DeleteTemplateUseCase,
  ],
  exports: [CreateTemplateUseCase, QueryTemplatesByProjectUseCase],
})
export class ConversationTemplatesModule {}
