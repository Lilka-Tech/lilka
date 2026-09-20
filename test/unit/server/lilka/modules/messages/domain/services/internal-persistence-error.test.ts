import { describe, expect, it } from 'bun:test';
import { isInternalPersistenceError } from '@/server/lilka/messages/domain/services/internal-persistence-error';

describe('isInternalPersistenceError', () => {
  it('recognizes the SQLite unique-constraint failure surfaced by the execution journal', () => {
    const message = 'sqlite_constraint: unique constraint failed: trace_event_entity.traceid, trace_event_entity.sourcereference';
    expect(isInternalPersistenceError(message)).toBe(true);
  });

  it.each([
    'sqlite_busy: database is locked',
    'queryfailederror: could not insert row',
    'unique constraint failed: execution_model_call_entity.id',
    'transaction is not started yet, start transaction before committing or rolling it back.',
    'transactionnotstartederror: transaction is not started yet',
    'cannot start a transaction within a transaction',
    'transaction already started for the given connection',
  ])('classifies persistence-layer error %s as internal', (message) => {
    expect(isInternalPersistenceError(message.toLowerCase())).toBe(true);
  });

  it.each([
    'socket hang up',
    'fetch failed',
    'the model refused the request',
    'rate limit exceeded',
  ])('does not misclassify provider/transport error %s as internal', (message) => {
    expect(isInternalPersistenceError(message.toLowerCase())).toBe(false);
  });
});
