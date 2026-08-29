import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

describe('cloud release scripts', () => {
  it('fails closed, validates and fingerprints an archive before restoring', () => {
    const source = readFileSync('src/infrastructure/tooling/cloud-restore-drill.ts', 'utf8');
    expect(source).toContain('/(restore|drill)/i');
    expect(source).toContain('target === process.env.DATABASE_URL');
    expect(source).toContain('isolated-non-production');
    expect(source).toContain("'--list'");
    expect(source).toContain('backupSha256');
    expect(source).toContain("'--exit-on-error'");
    expect(source).toContain('durationMs');
  });
  it('requires a successful terminal canary and writes timed evidence', () => {
    const source = readFileSync('src/infrastructure/tooling/cloud-canary.ts', 'utf8');
    expect(source).toContain("terminal.status !== 'succeeded'");
    expect(source).toContain('LILKA_CANARY_API_KEY');
    expect(source).toContain('LILKA_CANARY_TIMEOUT_MS');
    expect(source).toContain('evidencePath');
    expect(source).not.toContain('console.log(apiKey)');
  });
  it('keeps every external launch gate fail-closed with owner and evidence requirements', () => {
    const manifest = JSON.parse(readFileSync('src/infrastructure/repo/cloud-launch-gates.json', 'utf8'));
    expect(manifest.gates.map((gate: { id: string }) => gate.id)).toEqual([
      'stripe-marketplace',
      'security-isolation',
      'privacy-dpa',
      'marketplace-terms',
      'fiscal-connect',
      'restore-drill',
      'staging-rollout',
      'private-beta',
    ]);
    for (const gate of manifest.gates) {
      expect(gate.status).toBe('blocked');
      expect(gate.owner.length).toBeGreaterThan(3);
      expect(gate.requiredEvidence.length).toBeGreaterThan(0);
    }
  });
});
