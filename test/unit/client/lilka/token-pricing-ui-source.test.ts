import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('token pricing UI', () => {
  it('removes the hard-coded GPT-4o pre-run estimate', () => {
    const source = read('src/client/lilka/features/task-workflow/components/AgencyTaskCreateForm/AgencyTaskCreateForm.tsx');
    expect(source).not.toContain('Est. Max Cost');
    expect(source).not.toContain('estimateCost');
  });

  it('exposes provider billing mode and model pricing controls', () => {
    const providers = read('src/client/lilka/features/console/views/SettingsView/tabs/ProvidersTab.tsx');
    const models = read('src/client/lilka/features/console/views/SettingsView/tabs/ModelsTab.tsx');
    expect(providers).toContain("uiText('console.token.based.billing.052836')");
    expect(providers).toContain("uiText('console.local.no.billing.7739d4')");
    expect(models).toContain("uiText('console.price.per.million.tokens.123728')");
    expect(models).toContain("uiText('console.cached.input.1ca218')");
  });
});
