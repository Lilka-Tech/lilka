import { describe, expect, it } from 'bun:test';
import { GitMutationGrantService } from '@/server/lilka/tig/domain/services/git-mutation-grant.service';

describe('GitMutationGrantService', () => {
  const service = new GitMutationGrantService();

  it('authorizes only Git operations requested in the current user turn', () => {
    const grant = service.derive({ turnId: 'turn-1', scopeId: 'scope-1', userInstruction: 'Faça commit e push dessas mudanças.' });
    expect([...grant.operations]).toEqual(['commit', 'push', 'stage']);
    expect(() => service.assert(grant, 'commit')).not.toThrow();
    expect(() => service.assert(grant, 'rebase')).toThrow(/solicitada explicitamente/i);
  });

  it('does not infer a grant from unrelated instructions', () => {
    const grant = service.derive({ turnId: 'turn-2', scopeId: 'scope-1', userInstruction: 'Apenas explique o problema.' });
    expect(grant.operations.size).toBe(0);
    expect(() => service.assert(grant, 'push')).toThrow();
  });

  it('requires explicit destructive authorization', () => {
    const regular = service.derive({ turnId: 'turn-3', scopeId: 'scope-1', userInstruction: 'Faça push.' });
    expect(() => service.assert(regular, 'push', ['--force'])).toThrow(/exige uma solicitação explícita/i);
    const forced = service.derive({ turnId: 'turn-4', scopeId: 'scope-1', userInstruction: 'Faça force push.' });
    expect(() => service.assert(forced, 'push', ['--force-with-lease'])).not.toThrow();
    const branchOnly = service.derive({ turnId: 'turn-4b', scopeId: 'scope-1', userInstruction: 'Trabalhe na branch.' });
    expect(() => service.assert(branchOnly, 'branch', ['branch', '-d', 'feature/x'])).toThrow(/exige uma solicitação explícita/i);
  });

  it('expires at the end of its validity window', () => {
    const grant = service.derive({ turnId: 'turn-5', scopeId: 'scope-1', userInstruction: 'Faça commit.' });
    expect(() => service.assert({ ...grant, expiresAt: 0 }, 'commit')).toThrow(/turno/i);
  });

  it('maps opening a PR to the required real Git operations', () => {
    const grant = service.derive({ turnId: 'turn-6', scopeId: 'scope-1', userInstruction: 'Abra um PR com a alteração.' });
    expect([...grant.operations].sort()).toEqual(['branch', 'commit', 'push', 'stage']);
  });

  it('issues one server-owned grant and revokes it at turn completion', () => {
    service.issue({ turnId: 'turn-7', scopeId: 'scope-1', userInstruction: 'Faça commit.' });
    expect(() => service.require('turn-7', 'scope-1', 'commit')).not.toThrow();
    expect(() => service.require('turn-7', 'scope-2', 'commit')).toThrow(/turno/i);
    service.revoke('turn-7', 'scope-1');
    expect(() => service.require('turn-7', 'scope-1', 'commit')).toThrow(/turno/i);
  });

  it('issues an auditable UI grant limited to the selected operation', () => {
    const grant = service.issueUi({ operationId: 'operation-1', scopeId: 'scope-1', operation: 'checkout' });
    expect(grant.source).toBe('USER_UI');
    expect(grant.turnId).toBe('ui:operation-1');
    expect(() => service.assert(grant, 'checkout')).not.toThrow();
    expect(() => service.assert(grant, 'reset')).toThrow();
  });
});
