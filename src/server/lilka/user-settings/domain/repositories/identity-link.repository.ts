import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { IdentityLinkEntity } from '../entities/identity-link.entity';

@Injectable()
export class IdentityLinkRepository {
  constructor(
    @InjectRepository(IdentityLinkEntity)
    private readonly repo: Repository<IdentityLinkEntity>,
  ) {}

  /** Records (or refreshes) the link from a local author id to a signed-in account. Idempotent. */
  async link(localUuid: string, accountId: string, accountName: string | null): Promise<void> {
    await runSerializedRepositoryWrite(this.repo, () => this.repo.save({ localUuid, accountId, accountName }));
  }

  async findByLocalUuid(localUuid: string): Promise<IdentityLinkEntity | null> {
    return this.repo.findOne({ where: { localUuid } });
  }

  async findByLocalUuids(localUuids: string[]): Promise<IdentityLinkEntity[]> {
    if (localUuids.length === 0) return [];
    return this.repo.find({ where: { localUuid: In(localUuids) } });
  }
}
