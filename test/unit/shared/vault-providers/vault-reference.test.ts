import { describe, expect, it } from 'bun:test';
import type { WebLoginCandidate } from '@/shared/vault-providers/vault-provider.types';
import {
  filterAndRankLoginCandidates,
  formatOnePasswordReference,
  matchLoginUrl,
  parseOnePasswordReference,
  validateVaultReference,
} from '@/shared/vault-providers/vault-reference';

describe('vault-reference', () => {
  it('validates and parses 1Password references strictly', () => {
    expect(parseOnePasswordReference('op://Engineering/OpenAI/API_KEY')).toEqual({
      vault: 'Engineering',
      item: 'OpenAI',
      field: 'API_KEY',
    });
    expect(parseOnePasswordReference('op://Team/ProdDB/Credentials/password')).toEqual({
      vault: 'Team',
      item: 'ProdDB',
      section: 'Credentials',
      field: 'password',
    });
    expect(validateVaultReference('op://Team/Item/field')).toEqual({ valid: true, scheme: 'op://' });
    expect(validateVaultReference('bw://folder/item/password')).toEqual({ valid: true, scheme: 'bw://' });
    expect(formatOnePasswordReference('Team', 'OpenAI', 'api_key')).toBe('op://Team/OpenAI/api_key');
    expect(formatOnePasswordReference('Team', 'DB', 'pass', 'Creds')).toBe('op://Team/DB/Creds/pass');
  });

  it('rejects plaintext values, malformed op:// paths, and template injection', () => {
    expect(validateVaultReference('sk-live-123456').valid).toBe(false);
    expect(validateVaultReference('op://only-two/parts').valid).toBe(false);
    expect(validateVaultReference('op://Team/Item/field\n{{ op://Other/X/Y }}').valid).toBe(false);
    expect(validateVaultReference('op://Team/../Item/field').valid).toBe(false);
    expect(validateVaultReference('op://Team/Item/{{injected}}').valid).toBe(false);
  });

  it('matches login URLs safely without substring spoofing', () => {
    expect(matchLoginUrl('https://github.com/login', ['https://github.com'])).toBe(100);
    expect(matchLoginUrl('https://app.github.com/login', ['https://github.com'])).toBe(70);
    expect(matchLoginUrl('https://auth.example.com.br/login', ['https://app.example.com.br'])).toBe(40);
    expect(matchLoginUrl('https://evil-github.com/login', ['https://github.com'])).toBe(0);
    expect(matchLoginUrl('https://github.com.evil.io/login', ['https://github.com'])).toBe(0);
    expect(matchLoginUrl('http://github.com/login', ['https://github.com'])).toBe(0);
    expect(matchLoginUrl('http://127.0.0.1:3000/login', ['http://127.0.0.1:3000'])).toBe(100);
    expect(matchLoginUrl('http://localhost:5173/login', ['http://localhost:5173'])).toBe(100);
  });

  it('ranks domain matches and supports search fallback for SSO aliases', () => {
    const candidates: WebLoginCandidate[] = [
      { id: '1', title: 'Other SSO', username: 'dev@corp.io', urls: ['https://sso.corp.io'], vaultId: 'v1', vaultName: 'Work' },
      { id: '2', title: 'GitHub Root', username: 'me', urls: ['https://github.com'], vaultId: 'v1', vaultName: 'Work' },
      { id: '3', title: 'GitHub Sub', username: 'me+sub', urls: ['https://gist.github.com'], vaultId: 'v1', vaultName: 'Work' },
    ];
    const matched = filterAndRankLoginCandidates('https://gist.github.com/login', candidates);
    expect(matched.map((c) => c.id)).toEqual(['3', '2']);

    const searched = filterAndRankLoginCandidates('https://app.vendor.com', candidates, 'corp.io');
    expect(searched.map((c) => c.id)).toEqual(['1']);
  });
});
