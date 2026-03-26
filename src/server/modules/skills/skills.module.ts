import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SkillEntity } from './domain/entities/skill.entity';
import { SkillFileEntity } from './domain/entities/skill-file.entity';
import { SkillRepositoryService } from './domain/repositories/skill.repository';
import { SkillFileRepositoryService } from './domain/repositories/skill-file.repository';
import { SkillService } from './domain/services/skill.service';
import { SkillCliService } from './domain/services/skill-cli.service';
import { SkillFilesystemService } from './domain/services/skill-filesystem.service';
import { SkillRouter } from './inbound/routers/skill.router';
import { SkillsRegistry } from './outbound/adapters/skill.registry';

@Module({
  imports: [TypeOrmModule.forFeature([SkillEntity, SkillFileEntity])],
  providers: [SkillService, SkillRouter, SkillRepositoryService, SkillFileRepositoryService, SkillCliService, SkillFilesystemService, SkillsRegistry],
  exports: [SkillService],
})
export class SkillsModule {}
