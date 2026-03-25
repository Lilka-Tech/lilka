import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ToolsModule } from '../tools/tools.module';
import { UserSettingsModule } from '../user-settings/user-settings.module';
import { AiContract } from './domain/contracts/ai.contract';
import { MessageEntity } from './domain/entities/message.entity';
import { MessageMapper } from './domain/mappers/message.mapper';
import { MessageService } from './domain/services/message.service';
import { SubagentExecutorService } from './domain/services/subagent-executor.service';
import { AiAdapter } from './outbound/adapters/ai.adapter';
import { AiPort } from './outbound/ports/ai.port';

@Module({
  imports: [TypeOrmModule.forFeature([MessageEntity]), UserSettingsModule, ToolsModule],
  providers: [
    MessageService,
    MessageMapper,
    {
      provide: AiContract,
      useClass: AiAdapter,
    },
    AiAdapter,
    AiPort,
    SubagentExecutorService,
  ],
  exports: [MessageService, SubagentExecutorService],
})
export class MessagesModule {}
