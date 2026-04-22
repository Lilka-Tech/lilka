import type { EntityManager } from 'typeorm';

/**
 * Opaque transaction scope handed down to importer adapters so that all
 * writes across multiple upstream modules land in one atomic DB commit.
 *
 * TypeORM's `EntityManager` is the actual carrier — per the monorepo-
 * architecture spec, TypeORM primitives (`@Entity`, `@InjectRepository`,
 * `EntityManager`) are allowed in the domain because they describe the
 * persistence boundary, not another bounded context. The alias exists to
 * mark intent: "this is a domain-level transaction handle", and to give a
 * single place to swap the implementation if persistence ever changes.
 */
export type TransactionContext = EntityManager;
