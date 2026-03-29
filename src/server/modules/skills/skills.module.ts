import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SkillEntity } from './domain/entities/skill.entity';
import { SkillFileEntity } from './domain/entities/skill-file.entity';
import { SkillRepositoryService } from './domain/repositories/skill.repository';
import { SkillFileRepositoryService } from './domain/repositories/skill-file.repository';
import { SkillService } from './domain/services/skill.service';
import { SkillCliService } from './domain/services/skill-cli.service';
import { SkillFileSyncService } from './domain/services/skill-file-sync.service';
import { SkillFilesystemService } from './domain/services/skill-filesystem.service';
import { SkillScriptService } from './domain/services/skill-script.service';
import { SkillRouter } from './inbound/routers/skill.router';
import { SkillDirectoryScanner } from './outbound/adapters/skill-directory.scanner';
import { SkillFrontmatterParser } from './outbound/adapters/skill-frontmatter.parser';
import { SkillsRegistry } from './outbound/adapters/skill.registry';

@Module({
  imports: [TypeOrmModule.forFeature([SkillEntity, SkillFileEntity])],
  providers: [SkillService, SkillRouter, SkillRepositoryService, SkillFileRepositoryService, SkillCliService, SkillFilesystemService, SkillFileSyncService, SkillScriptService, SkillFrontmatterParser, SkillDirectoryScanner, SkillsRegistry],
  exports: [SkillService],
})
export class SkillsModule {}
