import { Module } from '@nestjs/common';
import { ProjectAuthorizationService } from './domain/services/project-authorization.service';

@Module({
  providers: [ProjectAuthorizationService],
  exports: [ProjectAuthorizationService],
})
export class ProjectAuthorizationModule {}
