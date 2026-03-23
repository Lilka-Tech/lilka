import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SkillEntity } from './domain/entities/skill.entity';
import { SkillRepositoryService } from './domain/repositories/skill.repository';
import { SkillService } from './domain/services/skill.service';
import { SkillCliService } from './domain/services/skill-cli.service';
import { SkillRouter } from './inbound/routers/skill.router';
import { SkillsRegistry } from './outbound/adapters/skill.registry';

@Module({
  imports: [TypeOrmModule.forFeature([SkillEntity])],
  providers: [SkillService, SkillRouter, SkillRepositoryService, SkillCliService, SkillsRegistry],
  exports: [SkillService],
})
export class SkillsModule {}
