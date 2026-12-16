import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OnboardingInterviewService } from '@/server/lilka/harness/application/services/onboarding-interview.service';
import { DotAgentsFileMutex } from '@/server/lilka/memories/domain/services/dotagents-file-mutex';

const roots: string[] = [];

async function fixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'lilka-onboarding-'));
  roots.push(root);
  return root;
}

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

describe('OnboardingInterviewService', () => {
  it('turns bounded-context answers into domains, axioms and a catalog', async () => {
    const root = await fixture();
    const service = new OnboardingInterviewService(new DotAgentsFileMutex());

    const result = await service.apply(root, [
      { context: 'Billing', summary: 'Invoices and payments', globs: ['src/billing/**'], decisions: ['Stripe is the provider'] },
      { context: 'Auth', summary: 'Sessions and tokens', globs: ['src/auth/**'], decisions: [] },
    ]);

    expect(result.domains.map((domain) => domain.slug)).toEqual(['billing', 'auth']);
    const overview = await readFile(join(root, 'memories', 'domains', 'billing', 'overview.md'), 'utf8');
    expect(overview).toContain('globs: ["src/billing/**"]');
    expect(overview).toContain('Invoices and payments');
    const decision = await readFile(join(root, 'memories', 'domains', 'billing', 'decision-1.md'), 'utf8');
    expect(decision).toContain('[AXI-01]');
    const catalog = await readFile(join(root, 'memories', 'domains', 'overview.md'), 'utf8');
    expect(catalog).toContain('[billing]');
    expect(catalog).toContain('[auth]');
  });

  it('does not duplicate the same decision on re-apply', async () => {
    const root = await fixture();
    const service = new OnboardingInterviewService(new DotAgentsFileMutex());
    const answers = [{ context: 'Auth', summary: 'Sessions', globs: [], decisions: ['Rotate tokens'] }];
    await service.apply(root, answers);
    await service.apply(root, answers);
    const decision = await readFile(join(root, 'memories', 'domains', 'auth', 'decision-1.md'), 'utf8');
    expect(decision.match(/Rotate tokens/g)).toHaveLength(1);
  });
});
