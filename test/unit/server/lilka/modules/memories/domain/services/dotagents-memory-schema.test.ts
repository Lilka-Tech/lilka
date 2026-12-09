import { describe, expect, it } from 'bun:test';
import { rotateHistory } from '@/server/lilka/memories/domain/services/dotagents-memory-files.service';
import { matchesDotAgentsGlob } from '@/server/shared/dotagents/dotagents-glob';
import {
  DOTAGENTS_MEMORY_HOOK_EVENT_ALIASES,
  formatFactLine,
  MemoryPolicyConfigSchema,
  mergeMemoryHooksFiles,
  parseConsolidatedUntil,
  parseFactLines,
  parseMemoryHooksFile,
  parseMemoryPolicyConfig,
  serializeMemoryPolicyConfig,
  withConsolidatedUntil,
} from '@/server/shared/dotagents/dotagents-memory.schema';

describe('DotAgents memory policy', () => {
  it('defaults an absent config to the documented policy', () => {
    const config = parseMemoryPolicyConfig(null);
    expect(config.version).toBe(1);
    expect(config.precedence.technical).toEqual(['subproject', 'project', 'user']);
    expect(config.precedence.communication).toEqual(['user', 'project', 'subproject']);
    expect(config.work).toEqual({ enforce_artifacts: false, history_max_bytes: 32768, cleanup_on_complete: 'keep' });
    expect(config.consolidation.trigger).toBe('hybrid');
    expect(config.retention.chronicle_period).toBe('weekly');
  });

  it('parses and round-trips a declarative policy', () => {
    const source = [
      'version: 1',
      'work:',
      '  enforce_artifacts: true',
      '  history_max_bytes: 4096',
      'consolidation:',
      '  trigger: threshold',
      '  pending_facts_threshold: 3',
      'retention:',
      '  auto_prune_consolidated: false',
      '  chronicle_period: daily',
    ].join('\n');
    const config = parseMemoryPolicyConfig(source);
    expect(config.work.enforce_artifacts).toBe(true);
    expect(config.work.history_max_bytes).toBe(4096);
    expect(config.consolidation.trigger).toBe('threshold');
    expect(config.retention.auto_prune_consolidated).toBe(false);
    expect(parseMemoryPolicyConfig(serializeMemoryPolicyConfig(config))).toEqual(config);
  });

  it('rejects out-of-range history ceilings', () => {
    expect(MemoryPolicyConfigSchema.safeParse({ work: { history_max_bytes: 1 } }).success).toBe(false);
  });
});

describe('DotAgents memory hooks file', () => {
  it('merges hooks by id with later scopes winning', () => {
    const user = parseMemoryHooksFile('hooks:\n  Stop:\n    - id: extractor\n      action: run_agent_task\n      model_tier: system1\n');
    const project = parseMemoryHooksFile(
      'hooks:\n  Stop:\n    - id: extractor\n      action: run_agent_task\n      model_tier: reasoning\n    - id: history\n      action: update_work_history\n',
    );
    const merged = mergeMemoryHooksFiles([user, project]);
    expect(merged.hooks.Stop).toHaveLength(2);
    expect(merged.hooks.Stop?.find((hook) => hook.id === 'extractor')?.model_tier).toBe('reasoning');
  });

  it('maps portable lifecycle names to Lilka events', () => {
    expect(DOTAGENTS_MEMORY_HOOK_EVENT_ALIASES.SessionStart).toBe('session_start');
    expect(DOTAGENTS_MEMORY_HOOK_EVENT_ALIASES.PreToolUse).toBe('tool_calling_before');
    expect(DOTAGENTS_MEMORY_HOOK_EVENT_ALIASES.Compact).toBe('context_compression_after');
    expect(DOTAGENTS_MEMORY_HOOK_EVENT_ALIASES.Stop).toBe('agent_message_after');
  });
});

describe('DotAgents facts and checkpoint', () => {
  it('formats and parses timestamped fact lines', () => {
    const line = formatFactLine('09:41:02', '  The   build uses bun  ');
    expect(line).toBe('[09:41:02] The build uses bun');
    expect(parseFactLines(`# log\n${line}\n`)).toEqual([{ time: '09:41:02', text: 'The build uses bun' }]);
  });

  it('writes and replaces the consolidation checkpoint', () => {
    const first = withConsolidatedUntil('[09:00:00] a\n', '09:00:00');
    expect(parseConsolidatedUntil(first)).toBe('09:00:00');
    const second = withConsolidatedUntil(first, '10:00:00');
    expect(second.match(/dotagents:consolidated-until/g)).toHaveLength(1);
    expect(parseConsolidatedUntil(second)).toBe('10:00:00');
  });
});

describe('DotAgents history rotation', () => {
  it('drops the oldest entries to respect the byte ceiling', () => {
    const source = '## one\n- a\n\n## two\n- b\n';
    const next = rotateHistory(source, 30, '## three\n- c');
    expect(next).toContain('## three');
    expect(next).not.toContain('## one');
    expect(Buffer.byteLength(next, 'utf8')).toBeLessThanOrEqual(30);
  });
});

describe('DotAgents glob matching', () => {
  it('matches recursive, basename and alternation patterns', () => {
    expect(matchesDotAgentsGlob('src/**/*.ts', 'src/server/app.ts')).toBe(true);
    expect(matchesDotAgentsGlob('src/**', 'src')).toBe(true);
    expect(matchesDotAgentsGlob('*.md', 'docs/readme.md')).toBe(true);
    expect(matchesDotAgentsGlob('{src,test}/**/*.ts', 'test/unit/a.test.ts')).toBe(true);
    expect(matchesDotAgentsGlob('src/**/*.ts', 'docs/readme.md')).toBe(false);
  });
});
