import type { BrowseSessionEntity } from '../entities/browse-session.entity';
import type { BrowseSessionQuery, CreateBrowseSessionInput, UpdateBrowseSessionInput } from '../types/browse-session.types';

export abstract class BrowseSessionRepository {
  abstract findAll(query?: BrowseSessionQuery): Promise<BrowseSessionEntity[]>;
  abstract findById(id: string): Promise<BrowseSessionEntity | null>;
  abstract findDefault(query: BrowseSessionQuery): Promise<BrowseSessionEntity | null>;
  abstract findRefreshable(now: Date): Promise<BrowseSessionEntity[]>;
  abstract create(input: CreateBrowseSessionInput & { cliSessionName: string }): Promise<BrowseSessionEntity>;
  abstract update(input: UpdateBrowseSessionInput): Promise<BrowseSessionEntity | null>;
  abstract clearDefaultForScope(input: CreateBrowseSessionInput): Promise<void>;
}
