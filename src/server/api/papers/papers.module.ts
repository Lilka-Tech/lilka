import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PaperEntity } from './domain/entities/paper.entity';
import { PaperRepository } from './domain/repositories/paper.repository';
import { PaperService } from './domain/services/paper.service';
import { PapersController } from './inbound/controllers/papers.controller';
import { LocalPaperWriteGuard, PublicPaperReadGuard } from './inbound/guards/papers.guards';
import { TypeOrmPaperRepository } from './outbound/adapters/typeorm-paper.repository';
import { PaperSeedService } from './outbound/seed/paper-seed.service';

@Module({
  imports: [TypeOrmModule.forFeature([PaperEntity])],
  controllers: [PapersController],
  providers: [PaperService, PaperSeedService, PublicPaperReadGuard, LocalPaperWriteGuard, { provide: PaperRepository, useClass: TypeOrmPaperRepository }],
})
export class PapersModule {}
