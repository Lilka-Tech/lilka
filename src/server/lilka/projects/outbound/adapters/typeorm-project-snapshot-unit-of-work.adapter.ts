import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { ProjectSnapshotUnitOfWorkContract } from '../../domain/contracts/project-snapshot-unit-of-work.contract';

/**
 * Rebinds repository-backed collaborators to one TypeORM EntityManager.
 *
 * Project snapshot import crosses several bounded-context repository ports. Those
 * ports intentionally do not expose TypeORM, so asking every port to grow a
 * transaction parameter would leak infrastructure through the domain. This
 * adapter creates transaction-scoped copies of the use case collaborators and
 * swaps only their TypeORM Repository instances for repositories owned by the
 * same manager/query runner.
 */
@Injectable()
export class TypeOrmProjectSnapshotUnitOfWorkAdapter extends ProjectSnapshotUnitOfWorkContract {
  constructor(private readonly dataSource: DataSource) {
    super();
  }

  run<TContext extends object, TResult>(context: TContext, work: (transactionalContext: TContext) => Promise<TResult>): Promise<TResult> {
    // Route through the SQLite write coordinator: SQLite allows only one
    // transaction per connection, so a raw `dataSource.transaction()` here can
    // collide with concurrent coordinated writes (e.g. bootstrap seeds, skill
    // mutations, Harness projection refresh) and fail with "cannot start a
    // transaction within a transaction". The coordinator serializes writers and
    // reuses an already-active transaction instead of nesting a second one.
    return runSerializedTransaction(this.dataSource, (manager) => work(this.bindObject(context, manager, new WeakMap<object, object>(), 0)));
  }

  private bindObject<T extends object>(source: T, manager: EntityManager, seen: WeakMap<object, object>, depth: number): T {
    if (source instanceof Repository) return manager.getRepository(source.target) as T;
    if (depth > 3 || this.isInfrastructureLeaf(source) || !this.containsRepository(source, depth, new WeakSet<object>())) return source;
    const existing = seen.get(source);
    if (existing) return existing as T;

    const clone = Object.create(Object.getPrototypeOf(source)) as T;
    seen.set(source, clone);
    for (const key of Reflect.ownKeys(source)) {
      const value = Reflect.get(source, key) as unknown;
      Reflect.set(clone, key, value && typeof value === 'object' ? this.bindObject(value as object, manager, seen, depth + 1) : value);
    }
    return clone;
  }

  private containsRepository(source: object, depth: number, seen: WeakSet<object>): boolean {
    if (source instanceof Repository) return true;
    if (depth > 3 || this.isInfrastructureLeaf(source) || seen.has(source)) return false;
    seen.add(source);
    return Reflect.ownKeys(source).some((key) => {
      const value = Reflect.get(source, key) as unknown;
      return Boolean(value && typeof value === 'object' && this.containsRepository(value as object, depth + 1, seen));
    });
  }

  private isInfrastructureLeaf(value: object): boolean {
    return value instanceof DataSource || value instanceof EntityManager || value instanceof Date || value instanceof Map || value instanceof Set;
  }
}
