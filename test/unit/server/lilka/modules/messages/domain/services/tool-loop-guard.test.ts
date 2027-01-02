import { describe, expect, it } from 'bun:test';
import {
  attachLoopGuardWarning,
  canonicalJson,
  DEFAULT_CIRCUIT_BREAKER_THRESHOLD,
  DEFAULT_CYCLE_CIRCUIT_BREAKER_THRESHOLD,
  DEFAULT_CYCLE_STOP_THRESHOLD,
  DEFAULT_CYCLE_WARNING_THRESHOLD,
  DEFAULT_ERROR_WARNING_THRESHOLD,
  DEFAULT_LOOP_WARNING_THRESHOLD,
  DEFAULT_STOP_THRESHOLD,
  extractNormalizedErrorSignature,
  fingerprintToolCall,
  isMutatingToolCall,
  ToolLoopGuard,
} from '@/server/lilka/messages/domain/services/tool-loop-guard';

describe('tool-loop-guard helpers', () => {
  it('canonicalJson produces identical output independent of key order and handles circular structures', () => {
    expect(canonicalJson({ b: 2, a: 1, nested: { y: true, x: undefined, z: null } })).toBe(canonicalJson({ a: 1, nested: { z: null, y: true }, b: 2 }));
    const cyclic: Record<string, unknown> = { name: 'self' };
    cyclic.self = cyclic;
    expect(canonicalJson(cyclic)).toBe('{"name":"self","self":"[Circular]"}');
  });

  it('fingerprintToolCall normalizes execute_tools and execute_tool argument aliases identically', () => {
    const a = fingerprintToolCall('execute_tool', { name: 'run_shell', args: { command: 'bun test', cwd: '.' } });
    const b = fingerprintToolCall('execute_tool', { name: 'run_shell', arguments: { cwd: '.', command: 'bun test' } });
    const c = fingerprintToolCall('execute_tool', { name: 'run_shell', parameters: { command: 'bun test', cwd: '.' } });
    const d = fingerprintToolCall('execute_tool', { name: 'run_shell', command: 'bun test', cwd: '.' });
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(c).toBe(d);

    const e1 = fingerprintToolCall('execute_tools', { name: 'run_shell', args: { command: 'bun test', cwd: '.' } });
    const e2 = fingerprintToolCall('execute_tools', { name: 'run_shell', arguments: { cwd: '.', command: 'bun test' } });
    const e3 = fingerprintToolCall('execute_tools', { name: 'run_shell', parameters: { command: 'bun test', cwd: '.' } });
    const e4 = fingerprintToolCall('execute_tools', { name: 'run_shell', command: 'bun test', cwd: '.' });
    expect(e1).toBe(e2);
    expect(e2).toBe(e3);
    expect(e3).toBe(e4);

    // Code mode with explicit code_mode: true or implicit code without name normalize identically
    const cm1 = fingerprintToolCall('execute_tools', { code_mode: true, code: 'return await tools.file_read({ path: "a" });', timeoutMs: 5000 });
    const cm2 = fingerprintToolCall('execute_tools', { code: 'return await tools.file_read({ path: "a" });', timeoutMs: 5000 });
    const cm3 = fingerprintToolCall('execute_tools', { code_mode: true, code: 'return await tools.file_read({ path: "b" });', timeoutMs: 5000 });
    expect(cm1).toBe(cm2);
    expect(cm1).not.toBe(cm3);
  });

  it('extractNormalizedErrorSignature normalizes transient code-mode paths, UUIDs, and timestamps', () => {
    const sig1 = extractNormalizedErrorSignature(
      'execute',
      {
        success: false,
        error: 'ENOENT at /tmp/lilka-code-mode-abc123/main.ts for 123e4567-e89b-12d3-a456-426614174000 at 2026-12-23T10:00:00Z',
      },
      false,
    );
    const sig2 = extractNormalizedErrorSignature(
      'execute',
      {
        success: false,
        error: 'ENOENT at /tmp/lilka-code-mode-xyz999/main.ts for 999e4567-e89b-12d3-a456-426614174999 at 2026-12-23T11:30:45.123Z',
      },
      false,
    );
    expect(sig1).toBeTruthy();
    expect(sig1).toBe(sig2);

    // Plain `{ error }` envelopes and non-zero exit codes are recognized as errors; normal outputs return null.
    expect(extractNormalizedErrorSignature('execute_tool', { error: 'Permission denied for tool "grep_search"' })).toBeTruthy();
    expect(extractNormalizedErrorSignature('run_shell', { output: 'fail', exitCode: 1 })).toBeTruthy();
    expect(extractNormalizedErrorSignature('run_shell', { output: 'ok', exitCode: 0 })).toBeNull();
    expect(extractNormalizedErrorSignature('file_read', 'export const ok = true;')).toBeNull();
  });

  it('attachLoopGuardWarning augments plain objects without mutating them and wraps primitives', () => {
    const original = { output: 'same', exitCode: 0 };
    const augmented = attachLoopGuardWarning(original, 'stop repeating') as Record<string, unknown>;
    expect(augmented).toEqual({ output: 'same', exitCode: 0, loopGuardWarning: 'stop repeating' });
    expect('loopGuardWarning' in original).toBe(false);

    expect(attachLoopGuardWarning('[object Object]', 'stop repeating')).toEqual({
      output: '[object Object]',
      loopGuardWarning: 'stop repeating',
    });
  });
});

describe('ToolLoopGuard thresholds and resets', () => {
  it('enforces default thresholds: warn at 3, short-circuit at 6, clean stop at 8', () => {
    expect(DEFAULT_LOOP_WARNING_THRESHOLD).toBe(3);
    expect(DEFAULT_ERROR_WARNING_THRESHOLD).toBe(4);
    expect(DEFAULT_CIRCUIT_BREAKER_THRESHOLD).toBe(6);
    expect(DEFAULT_STOP_THRESHOLD).toBe(8);

    const guard = new ToolLoopGuard();
    const args = { name: 'run_shell', args: { command: 'bun test' } };

    // Calls 1 & 2: allowed with no warning
    for (let i = 1; i <= 2; i += 1) {
      expect(guard.beforeExecute('execute_tool', args)).toEqual({ action: 'allow' });
      const after = guard.afterExecute('execute_tool', args, '[object Object]');
      expect(after.warned).toBe(false);
      expect(after.output).toBe('[object Object]');
      expect(guard.shouldStop()).toBe(false);
    }

    // Calls 3..5: Level 1 steer warning attached
    for (let i = 3; i <= 5; i += 1) {
      expect(guard.beforeExecute('execute_tool', args)).toEqual({ action: 'allow' });
      const after = guard.afterExecute('execute_tool', args, '[object Object]');
      expect(after.warned).toBe(true);
      expect(after.warning).toContain('execute_tool (run_shell)');
      expect(after.warning).toContain('search_tools');
      expect(after.output).toEqual({ output: '[object Object]', loopGuardWarning: after.warning });
      expect(guard.shouldStop()).toBe(false);
    }

    // Calls 6 & 7: Level 2 circuit breaker short-circuits without stopping turn yet
    for (let i = 6; i <= 7; i += 1) {
      const before = guard.beforeExecute('execute_tool', args);
      expect(before.action).toBe('short-circuit');
      if (before.action === 'short-circuit') {
        expect(before.shouldStop).toBe(false);
        expect(before.output.code).toBe('TOOL_LOOP_CIRCUIT_BREAKER');
        expect(before.output.loopGuard).toMatchObject({ level: 2, consecutiveCalls: i, shortCircuited: true, stopped: false });
      }
      expect(guard.shouldStop()).toBe(false);
    }

    // Call 8: Level 2 circuit breaker signals clean stop via shouldStop()
    const eighth = guard.beforeExecute('execute_tool', args);
    expect(eighth.action).toBe('short-circuit');
    if (eighth.action === 'short-circuit') {
      expect(eighth.shouldStop).toBe(true);
      expect(eighth.output.loopGuard.stopped).toBe(true);
    }
    expect(guard.shouldStop()).toBe(true);
    expect(guard.getDiagnostics()).toEqual({
      totalCalls: 8,
      maxIdenticalCallStreak: 8,
      maxIdenticalErrorStreak: 0,
      level1Warnings: 3,
      level2ShortCircuits: 3,
      stopped: true,
      stopReason: 'identical_call_loop',
      lastTriggeredTool: 'execute_tool (run_shell)',
    });
  });

  it('triggers Level 1 steer warning on 4th consecutive identical error even with varying args and stops at 8th', () => {
    const guard = new ToolLoopGuard();

    for (let i = 1; i <= 8; i += 1) {
      const args = { code: `fs.readdirSync("src") // attempt ${i}` };
      expect(guard.beforeExecute('execute', args)).toEqual({ action: 'allow' });
      const after = guard.afterExecute('execute', args, {
        success: false,
        error: `ENOENT: no such file or directory, scandir 'src' in /tmp/lilka-code-mode-run${i}`,
      });
      if (i < 4) {
        expect(after.warned).toBe(false);
        expect(guard.shouldStop()).toBe(false);
      } else if (i < 8) {
        expect(after.warned).toBe(true);
        expect((after.output as Record<string, unknown>).loopGuardWarning).toBe(after.warning);
        expect(guard.shouldStop()).toBe(false);
      } else {
        expect(after.warned).toBe(true);
        expect(after.shouldStop).toBe(true);
        expect(guard.shouldStop()).toBe(true);
      }
    }

    expect(guard.getDiagnostics()).toMatchObject({
      totalCalls: 8,
      maxIdenticalCallStreak: 1,
      maxIdenticalErrorStreak: 8,
      level1Warnings: 5,
      level2ShortCircuits: 0,
      stopped: true,
      stopReason: 'identical_error_loop',
      lastTriggeredTool: 'execute',
    });
  });

  it('resets streaks immediately on distinct calls or fresh successful outputs without false positives', () => {
    const guard = new ToolLoopGuard();

    // 20 distinct calls never trigger warnings
    for (let i = 0; i < 20; i += 1) {
      expect(guard.beforeExecute('file_read', { path: `src/file-${i}.ts` })).toEqual({ action: 'allow' });
      const after = guard.afterExecute('file_read', { path: `src/file-${i}.ts` }, `content-${i}`);
      expect(after.warned).toBe(false);
    }

    // Repeated identical polling call that succeeds with changing output resets streak every time
    for (let i = 0; i < 10; i += 1) {
      expect(guard.beforeExecute('check_status', { id: 'job-1' })).toEqual({ action: 'allow' });
      const after = guard.afterExecute('check_status', { id: 'job-1' }, { progress: i * 10 });
      expect(after.warned).toBe(false);
    }

    // Error streak resets immediately upon a successful call
    for (let i = 0; i < 3; i += 1) {
      guard.beforeExecute('execute', { code: `bad-${i}` });
      guard.afterExecute('execute', { code: `bad-${i}` }, { error: 'SyntaxError' });
    }
    guard.beforeExecute('execute', { code: 'good' });
    const recovered = guard.afterExecute('execute', { code: 'good' }, { ok: true });
    expect(recovered.warned).toBe(false);

    // A fresh single error after recovery does not trigger warning
    guard.beforeExecute('execute', { code: 'bad-again' });
    const singleErr = guard.afterExecute('execute', { code: 'bad-again' }, { error: 'SyntaxError' });
    expect(singleErr.warned).toBe(false);
    expect(guard.shouldStop()).toBe(false);
  });

  it('recovers cleanly if model changes strategy after Level 2 circuit breaker at call 6', () => {
    const guard = new ToolLoopGuard();
    const stuckArgs = { command: 'failing-cmd' };

    for (let i = 1; i <= 5; i += 1) {
      guard.beforeExecute('run_shell', stuckArgs);
      guard.afterExecute('run_shell', stuckArgs, { exitCode: 1, output: 'err' });
    }
    const sixth = guard.beforeExecute('run_shell', stuckArgs);
    expect(sixth.action).toBe('short-circuit');
    expect(guard.shouldStop()).toBe(false);

    // Model listens and switches to a different call
    expect(guard.beforeExecute('file_read', { path: 'package.json' })).toEqual({ action: 'allow' });
    const readResult = guard.afterExecute('file_read', { path: 'package.json' }, '{"name":"lilka"}');
    expect(readResult.warned).toBe(false);
    expect(guard.shouldStop()).toBe(false);
  });

  it('tracks execute_tools single-tool and code_mode loops with display labels and list_tools/search_tools hints', () => {
    const singleGuard = new ToolLoopGuard();
    const singleArgs = { name: 'run_shell', args: { command: 'bun test' } };
    for (let i = 1; i <= 3; i += 1) {
      expect(singleGuard.beforeExecute('execute_tools', singleArgs)).toEqual({ action: 'allow' });
      const after = singleGuard.afterExecute('execute_tools', singleArgs, { exitCode: 0, output: 'same' });
      expect(after.warned).toBe(i === 3);
      if (i === 3) {
        expect(after.warning).toContain('execute_tools (run_shell)');
        expect(after.warning).toContain('list_tools / search_tools');
      }
    }

    const codeModeGuard = new ToolLoopGuard();
    const cmArgs = { code_mode: true, code: 'return await tools.file_read({ path: "a.ts" });', timeoutMs: 3000 };
    for (let i = 1; i <= 6; i += 1) {
      const before = codeModeGuard.beforeExecute('execute_tools', cmArgs);
      if (i < 6) {
        expect(before).toEqual({ action: 'allow' });
        const after = codeModeGuard.afterExecute('execute_tools', cmArgs, { ok: true });
        expect(after.warned).toBe(i >= 3);
        if (i >= 3) {
          expect(after.warning).toContain('execute_tools (code_mode)');
          expect(after.warning).toContain('list_tools / search_tools');
        }
      } else {
        expect(before.action).toBe('short-circuit');
        if (before.action === 'short-circuit') {
          expect(before.output.loopGuard.toolName).toBe('execute_tools (code_mode)');
          expect(before.output.loopGuardWarning).toContain('list_tools / search_tools');
        }
      }
    }
    expect(codeModeGuard.getDiagnostics().lastTriggeredTool).toBe('execute_tools (code_mode)');
  });

  it('tracks thrown tool errors via afterError and warns at threshold', () => {
    const guard = new ToolLoopGuard();
    for (let i = 1; i <= 4; i += 1) {
      guard.beforeExecute('execute', { code: `throw-${i}` });
      const decision = guard.afterError('execute', { code: `throw-${i}` }, new Error('EACCES denied'));
      expect(decision.warned).toBe(i >= 4);
    }
    expect(guard.shouldStop()).toBe(false);
  });
});

describe('ToolLoopGuard D3 cycle detection (k=2..4) and sliding-window stagnation watchdog', () => {
  it('classifies direct, wrapped, and code_mode mutating tools accurately', () => {
    expect(isMutatingToolCall('file_write', { path: 'a.ts', content: 'x' })).toBe(true);
    expect(isMutatingToolCall('file_replace_text', { path: 'a.ts', search: 'a', replace: 'b' })).toBe(true);
    expect(isMutatingToolCall('ast_edit', {})).toBe(true);
    expect(isMutatingToolCall('create_agent', {})).toBe(true);
    expect(isMutatingToolCall('update_line', {})).toBe(true);
    expect(isMutatingToolCall('delete_step', {})).toBe(true);
    expect(isMutatingToolCall('send_task', {})).toBe(true);
    expect(isMutatingToolCall('create_task', {})).toBe(true);
    expect(isMutatingToolCall('execute_tools', { name: 'file_edit_range', args: {} })).toBe(true);
    expect(isMutatingToolCall('execute_tools', { code_mode: true, code: 'return await tools.file_replace_text({ path: "a.ts" });' })).toBe(true);

    expect(isMutatingToolCall('file_read', { path: 'a.ts' })).toBe(false);
    expect(isMutatingToolCall('run_shell', { command: 'git status' })).toBe(false);
    expect(isMutatingToolCall('execute_tools', { name: 'run_shell', args: { command: 'git diff' } })).toBe(false);
    expect(isMutatingToolCall('execute_tools', { code_mode: true, code: 'return await tools.run_shell({ command: "git status" });' })).toBe(false);
  });

  it('catches k=2 ping-pong cycles (git status <-> git diff): warns at 3 cycles, short-circuits at 5, stops at 7', () => {
    expect(DEFAULT_CYCLE_WARNING_THRESHOLD).toBe(3);
    expect(DEFAULT_CYCLE_CIRCUIT_BREAKER_THRESHOLD).toBe(5);
    expect(DEFAULT_CYCLE_STOP_THRESHOLD).toBe(7);

    const guard = new ToolLoopGuard();
    const pair = [
      { tool: 'execute_tools', args: { name: 'run_shell', args: { command: 'git status' } }, output: { exitCode: 0, output: 'M runtime/major_gc.c' } },
      { tool: 'execute_tools', args: { name: 'run_shell', args: { command: 'git diff' } }, output: { exitCode: 0, output: 'diff --git a/major_gc.c' } },
    ];

    // Cycles 1..2 (calls 1..4): clean allow, no warnings
    for (let cycle = 1; cycle <= 2; cycle += 1) {
      for (const step of pair) {
        expect(guard.beforeExecute(step.tool, step.args)).toEqual({ action: 'allow' });
        const after = guard.afterExecute(step.tool, step.args, step.output);
        expect(after.warned).toBe(false);
      }
    }

    // Cycle 3 (calls 5..6): completion of 3rd full cycle triggers Level 1 warning
    expect(guard.beforeExecute(pair[0].tool, pair[0].args)).toEqual({ action: 'allow' });
    expect(guard.afterExecute(pair[0].tool, pair[0].args, pair[0].output).warned).toBe(false);
    expect(guard.beforeExecute(pair[1].tool, pair[1].args)).toEqual({ action: 'allow' });
    const cycle3End = guard.afterExecute(pair[1].tool, pair[1].args, pair[1].output);
    expect(cycle3End.warned).toBe(true);
    expect(cycle3End.warning).toContain('2-step tool loop');
    expect(guard.shouldStop()).toBe(false);

    // Cycle 4 (calls 7..8): allowed with Level 1 warnings
    for (const step of pair) {
      expect(guard.beforeExecute(step.tool, step.args)).toEqual({ action: 'allow' });
      expect(guard.afterExecute(step.tool, step.args, step.output).warned).toBe(true);
    }

    // Cycle 5: call 9 allowed; call 10 completes 5th cycle -> Level 2 short-circuit without stopping yet
    expect(guard.beforeExecute(pair[0].tool, pair[0].args)).toEqual({ action: 'allow' });
    guard.afterExecute(pair[0].tool, pair[0].args, pair[0].output);
    const cycle5Block = guard.beforeExecute(pair[1].tool, pair[1].args);
    expect(cycle5Block.action).toBe('short-circuit');
    if (cycle5Block.action === 'short-circuit') {
      expect(cycle5Block.shouldStop).toBe(false);
      expect(cycle5Block.output.code).toBe('TOOL_LOOP_CIRCUIT_BREAKER');
      expect(cycle5Block.output.loopGuard).toMatchObject({ level: 2, cycleLength: 2, consecutiveCalls: 5, shortCircuited: true, stopped: false });
    }

    // Cycles 6..7: short-circuited and cleanly stopped at 7th full cycle (call 14)
    for (let i = 11; i <= 13; i += 1) {
      const step = pair[(i - 1) % 2];
      const before = guard.beforeExecute(step.tool, step.args);
      expect(before.action).toBe('short-circuit');
      if (before.action === 'short-circuit') expect(before.shouldStop).toBe(false);
    }
    const cycle7Stop = guard.beforeExecute(pair[1].tool, pair[1].args);
    expect(cycle7Stop.action).toBe('short-circuit');
    if (cycle7Stop.action === 'short-circuit') {
      expect(cycle7Stop.shouldStop).toBe(true);
      expect(cycle7Stop.output.loopGuard).toMatchObject({ level: 2, cycleLength: 2, consecutiveCalls: 7, stopped: true });
    }
    expect(guard.shouldStop()).toBe(true);
    expect(guard.getDiagnostics().stopReason).toBe('cycle_loop');
  });

  it('catches k=3 and k=4 repeating cycles at 3/5/7 full cycles', () => {
    for (const k of [3, 4]) {
      const guard = new ToolLoopGuard();
      const steps = Array.from({ length: k }, (_, idx) => ({
        tool: 'file_read',
        args: { path: `src/mod-${idx}.ts` },
        output: `contents-${idx}`,
      }));

      let firstWarnCall = -1;
      let firstShortCircuitCall = -1;
      let stopCall = -1;
      let callNum = 0;

      for (let cycle = 1; cycle <= 7; cycle += 1) {
        for (const step of steps) {
          callNum += 1;
          const before = guard.beforeExecute(step.tool, step.args);
          if (before.action === 'short-circuit') {
            if (firstShortCircuitCall === -1) firstShortCircuitCall = callNum;
            if (before.shouldStop && stopCall === -1) stopCall = callNum;
            continue;
          }
          const after = guard.afterExecute(step.tool, step.args, step.output);
          if (after.warned && firstWarnCall === -1) firstWarnCall = callNum;
        }
      }

      expect(firstWarnCall).toBe(k * 3);
      expect(firstShortCircuitCall).toBe(k * 5);
      expect(stopCall).toBe(k * 7);
      expect(guard.shouldStop()).toBe(true);
      expect(guard.getDiagnostics().stopReason).toBe('cycle_loop');
    }
  });

  it('does not false-positive on k=2 cycles whose outputs change each iteration', () => {
    const guard = new ToolLoopGuard();
    for (let cycle = 1; cycle <= 10; cycle += 1) {
      expect(guard.beforeExecute('run_shell', { command: 'git status' })).toEqual({ action: 'allow' });
      expect(guard.afterExecute('run_shell', { command: 'git status' }, { exitCode: 0, output: `status-${cycle}` }).warned).toBe(false);
      expect(guard.beforeExecute('run_shell', { command: 'git diff' })).toEqual({ action: 'allow' });
      expect(guard.afterExecute('run_shell', { command: 'git diff' }, { exitCode: 0, output: `diff-${cycle}` }).warned).toBe(false);
    }
    expect(guard.shouldStop()).toBe(false);
  });

  it('triggers sliding-window stagnation warning at 20 non-mutating repeated calls and stops at 32', () => {
    const guard = new ToolLoopGuard();
    // Irregular non-periodic order over 4 read-only calls (avoids k=2..4 exact cycles)
    const calls = [
      { tool: 'file_read', args: { path: 'a.ts' }, output: 'A' },
      { tool: 'file_read', args: { path: 'b.ts' }, output: 'B' },
      { tool: 'file_read', args: { path: 'c.ts' }, output: 'C' },
      { tool: 'file_read', args: { path: 'd.ts' }, output: 'D' },
    ];
    const irregularOrder = [0, 1, 2, 0, 3, 1, 2, 3, 0, 2, 1, 3, 0, 1, 3, 2, 0, 3, 1, 2, 3, 0, 2, 1, 0, 3, 2, 1, 3, 0, 1, 2];

    let warnedAt = -1;
    let stoppedAt = -1;
    for (let i = 0; i < irregularOrder.length; i += 1) {
      const step = calls[irregularOrder[i]];
      expect(guard.beforeExecute(step.tool, step.args)).toEqual({ action: 'allow' });
      const after = guard.afterExecute(step.tool, step.args, step.output);
      if (after.warned && warnedAt === -1) warnedAt = i + 1;
      if (after.shouldStop && stoppedAt === -1) stoppedAt = i + 1;
    }

    expect(warnedAt).toBe(20);
    expect(stoppedAt).toBe(32);
    expect(guard.shouldStop()).toBe(true);
    expect(guard.getDiagnostics().stopReason).toBe('stagnation_loop');
  });

  it('never false-positives during legitimate multi-step TDD with mutating edits, while failed edits do not count as progress', () => {
    const tddGuard = new ToolLoopGuard();
    for (let round = 0; round < 8; round += 1) {
      // Read, run failing test, apply real edit, re-run test
      expect(tddGuard.beforeExecute('file_read', { path: 'src/app.ts' })).toEqual({ action: 'allow' });
      expect(tddGuard.afterExecute('file_read', { path: 'src/app.ts' }, `v${round}`).warned).toBe(false);

      expect(tddGuard.beforeExecute('run_shell', { command: 'bun test' })).toEqual({ action: 'allow' });
      expect(tddGuard.afterExecute('run_shell', { command: 'bun test' }, { exitCode: 1, output: `fail-${round}` }).warned).toBe(false);

      expect(
        tddGuard.beforeExecute('execute_tools', { name: 'file_replace_text', args: { path: 'src/app.ts', search: `a${round}`, replace: `b${round}` } }),
      ).toEqual({
        action: 'allow',
      });
      expect(
        tddGuard.afterExecute(
          'execute_tools',
          { name: 'file_replace_text', args: { path: 'src/app.ts', search: `a${round}`, replace: `b${round}` } },
          { ok: true },
        ).warned,
      ).toBe(false);

      expect(tddGuard.beforeExecute('run_shell', { command: 'bun test' })).toEqual({ action: 'allow' });
      expect(tddGuard.afterExecute('run_shell', { command: 'bun test' }, { exitCode: 0, output: 'pass' }).warned).toBe(false);
    }
    expect(tddGuard.shouldStop()).toBe(false);

    // Failed edit calls (error payloads) do NOT clear stagnation
    const failedEditGuard = new ToolLoopGuard();
    const calls = [
      { tool: 'file_read', args: { path: 'a.ts' }, output: 'A' },
      { tool: 'file_replace_text', args: { path: 'a.ts', search: 'missing', replace: 'x' }, output: { success: false, error: 'SEARCH_NOT_FOUND' } },
      { tool: 'run_shell', args: { command: 'bun test' }, output: { exitCode: 1, output: 'same fail' } },
    ];
    const order = [0, 1, 2, 1, 0, 2, 0, 1, 2, 0, 2, 1, 0, 1, 2, 1, 0, 2, 0, 1];
    let warned = false;
    for (const idx of order) {
      const step = calls[idx];
      failedEditGuard.beforeExecute(step.tool, step.args);
      if (failedEditGuard.afterExecute(step.tool, step.args, step.output).warned) warned = true;
    }
    expect(warned).toBe(true);
  });
});
