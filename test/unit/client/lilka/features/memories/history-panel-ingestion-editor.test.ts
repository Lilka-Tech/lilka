import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Profile Computer History surface', () => {
  const source = readFileSync(resolve(process.cwd(), 'src/client/lilka/features/memories/components/HistoryPanel.tsx'), 'utf8');

  it('keeps only feature toggles and the personal Chronicle timeline', () => {
    expect(source).toContain('FeatureSwitch');
    expect(source).toContain('personal-chronicles-title');
    expect(source).toContain('query.data?.chronicles');
    expect(source).toContain('setting.trainingDataConsent !== false');
    expect(source).toContain('memories.history.training.description');
    expect(source).not.toContain('SystemBehaviorDetailPanel');
    expect(source).not.toContain('HistoryExecutionJournal');
    expect(source).not.toContain('HistoryDeletionPanel');
  });
});
