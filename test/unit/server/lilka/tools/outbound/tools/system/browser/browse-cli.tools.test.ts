import { describe, expect, it, mock } from 'bun:test';
import { BrowseCliToolsProvider } from '@/server/lilka/tools/outbound/tools/system/browser/browse-cli.tools';

const FAKE_SESSION = { id: 'session-1', metadata: {} } as any;

function buildProvider() {
  const browseCli = {
    status: mock(async () => ({ status: 'ok' })),
    doctor: mock(async () => ({ ready: true })),
    open: mock(async () => ({ ok: true })),
    snapshot: mock(async () => ({ stdout: 'snapshot output' })),
    click: mock(async () => ({ ok: true })),
    fill: mock(async () => ({ ok: true })),
    type: mock(async () => ({ ok: true })),
    press: mock(async () => ({ ok: true })),
    select: mock(async () => ({ ok: true })),
    wait: mock(async () => ({ ok: true })),
    get: mock(async () => ({ value: 'result' })),
    screenshot: mock(async () => ({ type: 'image', mimeType: 'image/png', data: 'abc', path: '/tmp/shot.png' })),
    tab: mock(async () => ({ ok: true })),
    network: mock(async () => ({ ok: true })),
    skills: mock(async () => ({ ok: true })),
    stop: mock(async () => ({ ok: true })),
  } as any;

  const createSessionUseCase = { execute: mock(async () => FAKE_SESSION) } as any;
  const querySessionsUseCase = { execute: mock(async () => [FAKE_SESSION]) } as any;
  const querySessionByIdUseCase = { execute: mock(async () => FAKE_SESSION) } as any;
  const resolveSession = { execute: mock(async () => FAKE_SESSION) } as any;
  const updateSession = { execute: mock(async () => FAKE_SESSION) } as any;

  const provider = new BrowseCliToolsProvider(browseCli, createSessionUseCase, querySessionsUseCase, querySessionByIdUseCase, resolveSession, updateSession);

  return { provider, browseCli, createSessionUseCase, querySessionsUseCase, querySessionByIdUseCase, resolveSession, updateSession };
}

const EXPECTED_TOOL_NAMES = [
  'browse_create_session',
  'browse_list_sessions',
  'browse_get_session',
  'browse_status',
  'browse_doctor',
  'browse_open',
  'browse_open_login_window',
  'browse_snapshot',
  'browse_click',
  'browse_fill',
  'browse_type',
  'browse_press',
  'browse_select',
  'browse_wait',
  'browse_get_url',
  'browse_get_title',
  'browse_get_text',
  'browse_get_markdown',
  'browse_get_html',
  'browse_screenshot',
  'browse_tab_list',
  'browse_tab_new',
  'browse_tab_switch',
  'browse_tab_close',
  'browse_network_on',
  'browse_network_off',
  'browse_network_path',
  'browse_network_clear',
  'browse_skills_list',
  'browse_skills_find',
  'browse_skills_add',
  'browse_stop',
];

describe('BrowseCliToolsProvider', () => {
  it('exposes every browse_* tool with the browser_cli group and a defined execute function', () => {
    const { provider } = buildProvider();
    const tools = provider.build();

    for (const name of EXPECTED_TOOL_NAMES) {
      expect(tools[name]).toBeDefined();
      expect(tools[name].name).toBe(name);
      expect(tools[name].group).toBe('browser_cli');
      expect(typeof tools[name].execute).toBe('function');
    }
    expect(Object.keys(tools).sort()).toEqual([...EXPECTED_TOOL_NAMES].sort());
  });

  it('browse_create_session delegates to CreateBrowseSessionUseCase and scopes ids by the chosen scope', async () => {
    const { provider, createSessionUseCase } = buildProvider();
    const tools = provider.build();

    await tools.browse_create_session.execute!({ name: 'Gmail', scope: 'project', projectId: 'proj-1', agencyId: 'agency-1' }, undefined);

    expect(createSessionUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Gmail', scope: 'project', projectId: 'proj-1', agencyId: null, agentId: null }),
    );
  });

  it('browse_list_sessions delegates to QueryBrowseSessionsUseCase with filters', async () => {
    const { provider, querySessionsUseCase } = buildProvider();
    const tools = provider.build();

    await tools.browse_list_sessions.execute!({ scope: 'user', status: 'active' }, undefined);

    expect(querySessionsUseCase.execute).toHaveBeenCalledWith(expect.objectContaining({ scope: 'user', status: 'active' }));
  });

  it('browse_get_session returns the session when found', async () => {
    const { provider } = buildProvider();
    const tools = provider.build();

    const result = await tools.browse_get_session.execute!({ id: 'session-1' }, undefined);
    expect(result).toBe(FAKE_SESSION);
  });

  it('browse_get_session throws a clear error when the session is not found', async () => {
    const { provider, querySessionByIdUseCase } = buildProvider();
    querySessionByIdUseCase.execute.mockResolvedValueOnce(null);
    const tools = provider.build();

    await expect(tools.browse_get_session.execute!({ id: 'missing' }, undefined)).rejects.toThrow(/not found/);
  });

  it('browse_doctor delegates directly to BrowseCliAdapter.doctor without resolving a session', async () => {
    const { provider, browseCli, resolveSession } = buildProvider();
    const tools = provider.build();

    const result = await tools.browse_doctor.execute!({}, undefined);

    expect(browseCli.doctor).toHaveBeenCalled();
    expect(resolveSession.execute).not.toHaveBeenCalled();
    expect(result).toEqual({ ready: true });
  });

  it('browse_open resolves a session, opens the URL, and marks the session active with the last URL', async () => {
    const { provider, browseCli, resolveSession, updateSession } = buildProvider();
    const tools = provider.build();

    await tools.browse_open.execute!({ url: 'https://example.com', sessionId: 'session-1' }, undefined);

    expect(resolveSession.execute).toHaveBeenCalledWith({ sessionId: 'session-1', context: { projectId: null, agencyId: null, agentId: null } });
    expect(browseCli.open).toHaveBeenCalledWith(FAKE_SESSION, 'https://example.com', { wait: undefined, timeoutMs: undefined }, undefined);
    expect(updateSession.execute).toHaveBeenCalledWith(expect.objectContaining({ id: 'session-1', status: 'active', lastUrl: 'https://example.com' }));
  });

  it('browse_open_login_window opens headed and includes a nextStep hint', async () => {
    const { provider, browseCli } = buildProvider();
    const tools = provider.build();

    const result = (await tools.browse_open_login_window.execute!({ url: 'https://mail.google.com' }, undefined)) as { nextStep: string };

    expect(browseCli.open).toHaveBeenCalledWith(FAKE_SESSION, 'https://mail.google.com', { wait: undefined, headed: true, timeoutMs: undefined }, undefined);
    expect(result.nextStep).toContain('headless browse_* tools');
  });

  it('browse_snapshot stores a preview of the snapshot on the session metadata', async () => {
    const { provider, browseCli, updateSession } = buildProvider();
    const tools = provider.build();

    await tools.browse_snapshot.execute!({ compact: true }, undefined);

    expect(browseCli.snapshot).toHaveBeenCalledWith(FAKE_SESSION, { compact: true }, undefined);
    expect(updateSession.execute).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'session-1', status: 'active', metadata: expect.objectContaining({ lastSnapshot: 'snapshot output' }) }),
    );
  });

  it('browse_click resolves the session, clicks the target, and marks the session used', async () => {
    const { provider, browseCli, updateSession } = buildProvider();
    const tools = provider.build();

    await tools.browse_click.execute!({ target: '@0-1' }, undefined);

    expect(browseCli.click).toHaveBeenCalledWith(FAKE_SESSION, '@0-1', undefined);
    expect(updateSession.execute).toHaveBeenCalledWith(expect.objectContaining({ id: 'session-1', status: 'active' }));
  });

  it('browse_fill passes the value and pressEnter flag through', async () => {
    const { provider, browseCli } = buildProvider();
    const tools = provider.build();

    await tools.browse_fill.execute!({ target: '#email', value: 'a@b.com', pressEnter: true }, undefined);

    expect(browseCli.fill).toHaveBeenCalledWith(FAKE_SESSION, '#email', 'a@b.com', { pressEnter: true }, undefined);
  });

  it('browse_type forwards the text to the active session', async () => {
    const { provider, browseCli } = buildProvider();
    const tools = provider.build();

    await tools.browse_type.execute!({ text: 'hello' }, undefined);

    expect(browseCli.type).toHaveBeenCalledWith(FAKE_SESSION, 'hello', undefined);
  });

  it('browse_press forwards the key/chord', async () => {
    const { provider, browseCli } = buildProvider();
    const tools = provider.build();

    await tools.browse_press.execute!({ key: 'Meta+K' }, undefined);

    expect(browseCli.press).toHaveBeenCalledWith(FAKE_SESSION, 'Meta+K', undefined);
  });

  it('browse_select forwards target, value, and byValue', async () => {
    const { provider, browseCli } = buildProvider();
    const tools = provider.build();

    await tools.browse_select.execute!({ target: '#country', value: 'BR', byValue: true }, undefined);

    expect(browseCli.select).toHaveBeenCalledWith(FAKE_SESSION, '#country', 'BR', { byValue: true }, undefined);
  });

  it('browse_wait forwards kind/value/state', async () => {
    const { provider, browseCli } = buildProvider();
    const tools = provider.build();

    await tools.browse_wait.execute!({ kind: 'selector', value: '#done', state: 'visible' }, undefined);

    expect(browseCli.wait).toHaveBeenCalledWith(FAKE_SESSION, 'selector', '#done', { state: 'visible', timeoutMs: undefined }, undefined);
  });

  it.each([
    ['browse_get_url', 'url'],
    ['browse_get_title', 'title'],
    ['browse_get_text', 'text'],
    ['browse_get_markdown', 'markdown'],
    ['browse_get_html', 'html'],
  ])('%s reads the "%s" field via BrowseCliAdapter.get', async (toolName, field) => {
    const { provider, browseCli } = buildProvider();
    const tools = provider.build();

    await tools[toolName].execute!({ target: 'body' }, undefined);

    expect(browseCli.get).toHaveBeenCalledWith(FAKE_SESSION, field, 'body', undefined);
  });

  it('browse_screenshot stores the screenshot path and its toModelOutput renders file-data', async () => {
    const { provider, browseCli, updateSession } = buildProvider();
    const tools = provider.build();

    const output = await tools.browse_screenshot.execute!({ fullPage: true }, undefined);

    expect(browseCli.screenshot).toHaveBeenCalledWith(FAKE_SESSION, { fullPage: true }, undefined);
    expect(updateSession.execute).toHaveBeenCalledWith(expect.objectContaining({ metadata: expect.objectContaining({ lastScreenshotPath: '/tmp/shot.png' }) }));

    const formatted = tools.browse_screenshot.toModelOutput?.({ toolCallId: 'call-1', input: {}, output }) as {
      type: string;
      value: Array<{ type: string; mediaType: string; data: string }>;
    };
    expect(formatted).toEqual({ type: 'content', value: [{ type: 'file-data', data: 'abc', mediaType: 'image/png' }] });
  });

  it.each([
    ['browse_tab_list', 'list'],
    ['browse_tab_new', 'new'],
    ['browse_tab_switch', 'switch'],
    ['browse_tab_close', 'close'],
  ])('%s calls BrowseCliAdapter.tab with action "%s"', async (toolName, action) => {
    const { provider, browseCli } = buildProvider();
    const tools = provider.build();

    await tools[toolName].execute!({ value: 'tab-a' }, undefined);

    expect(browseCli.tab).toHaveBeenCalledWith(FAKE_SESSION, action, 'tab-a', undefined);
  });

  it.each([
    ['browse_network_on', 'on'],
    ['browse_network_off', 'off'],
    ['browse_network_path', 'path'],
    ['browse_network_clear', 'clear'],
  ])('%s calls BrowseCliAdapter.network with action "%s"', async (toolName, action) => {
    const { provider, browseCli } = buildProvider();
    const tools = provider.build();

    await tools[toolName].execute!({}, undefined);

    expect(browseCli.network).toHaveBeenCalledWith(FAKE_SESSION, action, undefined);
  });

  it.each([
    ['browse_skills_list', 'list'],
    ['browse_skills_find', 'find'],
    ['browse_skills_add', 'add'],
  ])('%s calls BrowseCliAdapter.skills with action "%s" and does not resolve a session', async (toolName, action) => {
    const { provider, browseCli, resolveSession } = buildProvider();
    const tools = provider.build();

    await tools[toolName].execute!({ query: 'gmail-login' }, undefined);

    expect(browseCli.skills).toHaveBeenCalledWith(action, 'gmail-login', undefined);
    expect(resolveSession.execute).not.toHaveBeenCalled();
  });

  it('browse_stop stops the session and marks it stopped', async () => {
    const { provider, browseCli, updateSession } = buildProvider();
    const tools = provider.build();

    await tools.browse_stop.execute!({}, undefined);

    expect(browseCli.stop).toHaveBeenCalledWith(FAKE_SESSION, undefined);
    expect(updateSession.execute).toHaveBeenCalledWith({ id: 'session-1', status: 'stopped', lastUsedAt: expect.any(Date) });
  });

  it('propagates errors from the underlying BrowseCliAdapter without swallowing them', async () => {
    const { provider, browseCli } = buildProvider();
    browseCli.open.mockRejectedValueOnce(new Error('browse daemon not running'));
    const tools = provider.build();

    await expect(tools.browse_open.execute!({ url: 'https://example.com' }, undefined)).rejects.toThrow('browse daemon not running');
  });
});
