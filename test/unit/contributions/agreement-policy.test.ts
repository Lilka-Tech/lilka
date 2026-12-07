import { describe, expect, it } from 'bun:test';
import { evaluateContributors, signatureFor } from '../../../src/infrastructure/repo/scripts/contributions/agreement-policy.mjs';

const hash = 'a'.repeat(64);
const comment = (login = 'alice', body = signatureFor('1.0', hash, 'Alice Example'), type = 'User') => ({
  user: { login, type },
  body,
  html_url: 'https://github.com/Lilka-Tech/lilka/pull/1#issuecomment-1',
  updated_at: '2026-09-07T12:00:00Z',
});
const check = (comments: ReturnType<typeof comment>[], extra = {}) => evaluateContributors({ authors: ['alice'], comments, version: '1.0', hash, ...extra });
describe('authenticated contributor agreement', () => {
  it('records the signer, public name and verifiable comment', () => {
    const result = check([comment()]);
    expect(result.ok).toBe(true);
    expect(result.records[0]).toMatchObject({
      login: 'alice',
      name: 'Alice Example',
      basis: 'signed comment',
      commentUrl: expect.stringContaining('issuecomment-1'),
    });
  });
  it('rejects a statement published by another user or bot', () => {
    expect(check([comment('maintainer')]).ok).toBe(false);
    expect(check([comment('alice', undefined, 'Bot')]).ok).toBe(false);
  });
  it('requires the exact current version and hash', () => {
    expect(check([comment('alice', signatureFor('0.9', hash, 'Alice'))]).ok).toBe(false);
    expect(check([comment('alice', signatureFor('1.0', 'b'.repeat(64), 'Alice'))]).ok).toBe(false);
  });
  it('does not accept a quotation, a checkbox, a withdrawn statement or an empty name', () => {
    for (const body of [
      '> ' + signatureFor('1.0', hash, 'Alice'),
      '- [x] I agree',
      signatureFor('1.0', hash, 'Alice') + '\nI withdraw this statement',
      signatureFor('1.0', hash, ''),
    ])
      expect(check([comment('alice', body)]).ok).toBe(false);
    expect(check([]).ok).toBe(false);
  });
  it('requires each human author and fails closed for unresolved identities', () => {
    expect(check([comment()], { authors: ['alice', 'bob'] }).missing).toEqual(['bob']);
    expect(check([comment()], { unknownAuthors: ['Unlinked author'] }).ok).toBe(false);
  });
  it('normalizes account case and distinguishes licensors from signatures', () => {
    const result = check([], { authors: ['CALEUL', 'caleul'], licensors: ['Caleul'] });
    expect(result.ok).toBe(true);
    expect(result.records).toEqual([{ login: 'caleul', basis: 'project licensor' }]);
  });
});
