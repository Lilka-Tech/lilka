import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('token pricing UI', () => {
  it('shows local and unavailable states instead of coercing missing cost to zero', () => {
    const source = read('src/client/lilka/components/molecules/AgentMsg/AgentMsg.tsx');
    expect(source).toContain("costStatus === 'local' ? 'Local'");
    expect(source).toContain("'Custo indisponível'");
    expect(source).not.toContain('const value = costUsd ?? 0');
  });

  it('removes the hard-coded GPT-4o pre-run estimate', () => {
    const source = read('src/client/lilka/features/task-workflow/components/AgencyTaskCreateForm/AgencyTaskCreateForm.tsx');
    expect(source).not.toContain('Est. Max Cost');
    expect(source).not.toContain('estimateCost');
  });

  it('exposes provider billing mode and model pricing controls', () => {
    const providers = read('src/client/lilka/features/console/views/SettingsView/tabs/ProvidersTab.tsx');
    const models = read('src/client/lilka/features/console/views/SettingsView/tabs/ModelsTab.tsx');
    expect(providers).toContain('Cobrança por tokens');
    expect(providers).toContain('Local, sem cobrança');
    expect(models).toContain('Preço por milhão de tokens');
    expect(models).toContain('Entrada em cache');
  });
});
