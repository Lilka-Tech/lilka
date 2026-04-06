import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CommandEntity } from './domain/entities/command.entity';
import { CommandService } from './domain/services/command.service';
import { CommandRouter } from './inbound/routers/command.router';

@Module({
  imports: [TypeOrmModule.forFeature([CommandEntity])],

  providers: [CommandRouter, CommandService],
  exports: [CommandService],
})
export class CommandsModule {}
