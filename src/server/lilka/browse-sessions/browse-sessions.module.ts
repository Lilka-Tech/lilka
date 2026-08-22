import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BrowseCliPort } from './domain/contracts/browse-cli.port';
import { BrowseSessionEntity } from './domain/entities/browse-session.entity';
import { BrowseSessionRepository } from './domain/repositories/browse-session.repository';
import { BrowseSessionNameService } from './domain/services/browse-session-name.service';
import { BrowseSessionRefreshService } from './domain/services/browse-session-refresh.service';
import { CreateBrowseSessionUseCase } from './domain/use-cases/create-browse-session.use-case';
import { QueryBrowseSessionByIdUseCase } from './domain/use-cases/query-browse-session-by-id.use-case';
import { QueryBrowseSessionsUseCase } from './domain/use-cases/query-browse-sessions.use-case';
import { ResolveBrowseSessionUseCase } from './domain/use-cases/resolve-browse-session.use-case';
import { UpdateBrowseSessionUseCase } from './domain/use-cases/update-browse-session.use-case';
import { BrowseSessionRouter } from './inbound/routers/browse-session.router';
import { BrowseCliAdapter } from './outbound/adapters/browse-cli.adapter';
import { BrowseSessionRepositoryAdapter } from './outbound/adapters/browse-session.repository.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([BrowseSessionEntity])],
  providers: [
    BrowseSessionRouter,
    BrowseSessionNameService,
    BrowseSessionRefreshService,
    BrowseCliAdapter,
    { provide: BrowseCliPort, useClass: BrowseCliAdapter },
    CreateBrowseSessionUseCase,
    QueryBrowseSessionsUseCase,
    QueryBrowseSessionByIdUseCase,
    UpdateBrowseSessionUseCase,
    ResolveBrowseSessionUseCase,
    { provide: BrowseSessionRepository, useClass: BrowseSessionRepositoryAdapter },
  ],
  exports: [
    BrowseSessionRepository,
    BrowseCliAdapter,
    BrowseCliPort,
    CreateBrowseSessionUseCase,
    QueryBrowseSessionsUseCase,
    QueryBrowseSessionByIdUseCase,
    UpdateBrowseSessionUseCase,
    ResolveBrowseSessionUseCase,
    BrowseSessionRefreshService,
  ],
})
export class BrowseSessionsModule {}
