import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILTIN_BACKGROUND_PRESETS, DEFAULT_ACTIVE_BACKGROUND_NAME } from '@/server/lilka/backgrounds/outbound/seed/appearance-background.seed';

describe('HomePage minimalist contract', () => {
  const source = () => readFileSync(join(process.cwd(), 'src/client/lilka/features/home/HomePage.tsx'), 'utf-8');

  it('renders the minimalist lilkagent chat with proactive onboarding and empty welcome message', () => {
    const code = source();
    expect(code).toContain('homeMode');
    expect(code).toContain('hideContextNav');
    expect(code).toContain('openInLocalDraft');
    expect(code).toContain('embeddedInWorkShell');
    expect(code).toContain('onInterceptFirstSend');
    expect(code).toContain('needsProactiveOnboarding');
    expect(code).toContain('onQueueUserMessage');
    expect(code).toContain('emptyThreadHeader');
    expect(code).toContain('<HomeOnboardingThread');
    expect(code).toContain('<HomeWelcomeMessage');
    expect(code).not.toContain('HomeProjectCatalog');
    expect(code).not.toContain('HomeProviderSetup');
    expect(code).not.toContain('HomeLilkagentOnboarding');
  });
});

describe('Built-in background presets', () => {
  it('keeps only No effect, Technical grid and Lines with No effect as default', () => {
    expect(DEFAULT_ACTIVE_BACKGROUND_NAME).toBe('Sem efeito');
    const names = BUILTIN_BACKGROUND_PRESETS.map((preset) => preset.name);
    expect(names).toEqual(['Sem efeito', 'Grade técnica', 'Linhas']);
  });
});
