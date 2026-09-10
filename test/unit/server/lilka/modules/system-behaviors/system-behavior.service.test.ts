import { describe, expect, it } from 'bun:test';
import {
  behaviorAgentId,
  behaviorSettingsRevision,
  migrateCompressionPrompt,
  promptRevision,
  resolveAgentlessConfig,
} from '@/server/lilka/system-behaviors/application/services/behavior-prompt';
import { CODEX_COMPACTION_PROMPT } from '@/server/shared/prompts/codex-compaction.prompt';

describe('project behavior prompt migration', () => {
  it('keeps a single customized variant rather than selecting unchanged factory text', () => {
    expect(migrateCompressionPrompt({ conversation: CODEX_COMPACTION_PROMPT, preflight: 'custom' }).prompt).toBe('custom');
  });
  it('keeps factory when legacy variants are absent and honors the explicit new prompt', () => {
    expect(migrateCompressionPrompt({}).prompt).toBe(CODEX_COMPACTION_PROMPT);
    expect(migrateCompressionPrompt({ prompt: 'new', conversation: 'legacy' }).prompt).toBe('new');
  });
  it('derives a stable id for the legacy title agency by project and role', () => {
    expect(behaviorAgentId('a', 'title-agency')).toBe(behaviorAgentId('a', 'title-agency'));
    expect(behaviorAgentId('a', 'title-agency')).not.toBe(behaviorAgentId('b', 'title-agency'));
    expect(behaviorAgentId('a', 'title-agency')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(promptRevision('changed')).not.toBe(promptRevision('original'));
  });
});

describe('agent-less behavior configuration', () => {
  it('resolves compression defaults and honors overrides without any agent', () => {
    const defaults = resolveAgentlessConfig('context-compression', {});
    expect(defaults.systemPrompt).toBe(CODEX_COMPACTION_PROMPT);
    expect(defaults.taskPrompt.length).toBeGreaterThan(0);
    expect(defaults.modelId).toBeNull();

    const overridden = resolveAgentlessConfig('context-compression', { systemPrompt: 'custom', taskPrompt: 'task', modelId: 'm1' });
    expect(overridden.systemPrompt).toBe('custom');
    expect(overridden.taskPrompt).toBe('task');
    expect(overridden.modelId).toBe('m1');
  });
  it('resolves streaming-status defaults and treats blank model as no override', () => {
    const config = resolveAgentlessConfig('streaming-status', { modelId: '   ' });
    expect(config.systemPrompt.length).toBeGreaterThan(0);
    expect(config.modelId).toBeNull();
  });
  it('produces an order-independent settings revision that changes when prompts change', () => {
    const a = behaviorSettingsRevision({ systemPrompt: 'x', taskPrompt: 'y' });
    const b = behaviorSettingsRevision({ taskPrompt: 'y', systemPrompt: 'x' });
    expect(a).toBe(b);
    expect(behaviorSettingsRevision({ systemPrompt: 'z' })).not.toBe(a);
  });
});
