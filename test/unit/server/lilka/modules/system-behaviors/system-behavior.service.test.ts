import { describe, expect, it } from 'bun:test';
import { behaviorAgentId, migrateCompressionPrompt, promptRevision } from '@/server/lilka/system-behaviors/application/services/behavior-prompt';
import { CODEX_COMPACTION_PROMPT } from '@/server/shared/prompts/codex-compaction.prompt';

describe('project behavior prompt migration', () => {
  it('keeps a single customized variant rather than selecting unchanged factory text', () => {
    expect(migrateCompressionPrompt({ conversation: CODEX_COMPACTION_PROMPT, preflight: 'custom' }).prompt).toBe('custom');
  });
  it('keeps factory when legacy variants are absent and honors the explicit new prompt', () => {
    expect(migrateCompressionPrompt({}).prompt).toBe(CODEX_COMPACTION_PROMPT);
    expect(migrateCompressionPrompt({ prompt: 'new', conversation: 'legacy' }).prompt).toBe('new');
  });
  it('identifies fixed agents by project and role, not display name', () => {
    expect(behaviorAgentId('a', 'compression')).toBe(behaviorAgentId('a', 'compression'));
    expect(behaviorAgentId('a', 'compression')).not.toBe(behaviorAgentId('b', 'compression'));
    expect(behaviorAgentId('a', 'compression')).not.toBe(behaviorAgentId('a', 'status'));
    expect(behaviorAgentId('a', 'compression')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(promptRevision('changed')).not.toBe(promptRevision('original'));
  });
});
