import { Module } from '@nestjs/common';
import { DiffParserService } from './domain/services/diff-parser.service';

@Module({
  providers: [DiffParserService],
  exports: [DiffParserService],
})
export class ConversationChangesModule {}
