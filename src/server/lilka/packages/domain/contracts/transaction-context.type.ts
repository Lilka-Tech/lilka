import type { EntityManager } from 'typeorm';

/**
 * Opaque transaction scope handed down to importer adapters so that all
 * writes across multiple upstream modules land in one atomic DB commit.
 *
 * TypeORM's `EntityManager` is the concrete carrier. The alias marks
 * intent ("this is a domain-level transaction handle") and centralizes
 * the swap-point if the persistence strategy ever changes.
 */
export type TransactionContext = EntityManager;
