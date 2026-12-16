import { afterEach, describe, expect, it } from 'bun:test';
import {
  cancelWorkBrowserCollab,
  getActiveWorkBrowserCollab,
  pollWorkBrowserCollab,
  resolveWorkBrowserCollabFromUi,
  startWorkBrowserCollab,
} from '@/client/lilka/electron/work-browser-collab';
import {
  checkTabOriginAllowed,
  clearProjectTabStates,
  configureTabState,
  getTabScriptState,
  isTabReadOnly,
  listTabIdsInGroup,
  resolveTabIdOrAlias,
  setTabScriptState,
} from '@/client/lilka/electron/work-browser-tab-state';

describe('work-browser collaboration (handoff / demonstrate) and tab state', () => {
  afterEach(async () => {
    await cancelWorkBrowserCollab('proj-collab');
    clearProjectTabStates('proj-collab');
  });

  it('starts handoff, notifies UI, wakes poll immediately on user Continue, and clears active state', async () => {
    const events: Array<{ channel: string; payload: Record<string, unknown> }> = [];
    const host = { notifyRenderer: (channel: string, payload: Record<string, unknown>) => events.push({ channel, payload }) };

    const started = await startWorkBrowserCollab(host, 'proj-collab', {
      mode: 'handoff',
      message: 'Complete 2FA login',
      timeoutMs: 30_000,
    });
    expect(started.status).toBe('waiting');
    expect(getActiveWorkBrowserCollab('proj-collab')?.collabId).toBe(started.collabId);
    expect(events.some((e) => e.channel === 'work-browser-collab-state')).toBe(true);

    const pollPromise = pollWorkBrowserCollab('proj-collab', started.collabId, 10_000);
    await new Promise((r) => setTimeout(r, 25));
    const resolved = await resolveWorkBrowserCollabFromUi('proj-collab', started.collabId, 'resumed');
    expect(resolved.ok).toBe(true);

    const outcome = await pollPromise;
    expect(outcome.status).toBe('resumed');
    expect(getActiveWorkBrowserCollab('proj-collab')).toBeNull();
  });

  it('cancels active demonstrate session cleanly', async () => {
    const host = { notifyRenderer: () => {} };
    const started = await startWorkBrowserCollab(host, 'proj-collab', {
      mode: 'demonstrate',
      message: 'Show how to create an invoice',
      timeoutMs: 30_000,
    });
    expect(started.mode).toBe('demonstrate');
    const cancelled = await cancelWorkBrowserCollab('proj-collab', started.collabId);
    expect(cancelled.cancelled).toBe(true);
    const poll = await pollWorkBrowserCollab('proj-collab', started.collabId, 200);
    expect(poll.status).toBe('cancelled');
  });

  it('enforces tab aliases, groups, readOnly, allowedOrigins, and persistent script state', () => {
    configureTabState('proj-collab', 'tab-abc', {
      alias: 'staging-admin',
      group: 'qa-run',
      readOnly: true,
      allowedOrigins: ['https://app.example.com', '*.docs.example.com', 'http://localhost:3000'],
    });

    expect(resolveTabIdOrAlias('proj-collab', 'staging-admin')).toBe('tab-abc');
    expect(listTabIdsInGroup('proj-collab', 'qa-run')).toEqual(['tab-abc']);
    expect(isTabReadOnly('proj-collab', 'tab-abc')).toBe(true);

    expect(checkTabOriginAllowed('proj-collab', 'tab-abc', 'https://app.example.com/dashboard').allowed).toBe(true);
    expect(checkTabOriginAllowed('proj-collab', 'tab-abc', 'https://v2.docs.example.com/intro').allowed).toBe(true);
    expect(checkTabOriginAllowed('proj-collab', 'tab-abc', 'http://localhost:3000/test').allowed).toBe(true);
    expect(checkTabOriginAllowed('proj-collab', 'tab-abc', 'https://evil.other.com/phish').allowed).toBe(false);

    setTabScriptState('proj-collab', 'tab-abc', { cursor: 42, items: ['a', 'b'] });
    expect(getTabScriptState('proj-collab', 'tab-abc')).toEqual({ cursor: 42, items: ['a', 'b'] });
  });
});
