import { Injectable } from '@nestjs/common';
import type { BrowseSessionEntity } from '@/server/lilka/browse-sessions/domain/entities/browse-session.entity';
import { CreateBrowseSessionUseCase } from '@/server/lilka/browse-sessions/domain/use-cases/create-browse-session.use-case';
import { QueryBrowseSessionByIdUseCase } from '@/server/lilka/browse-sessions/domain/use-cases/query-browse-session-by-id.use-case';
import { QueryBrowseSessionsUseCase } from '@/server/lilka/browse-sessions/domain/use-cases/query-browse-sessions.use-case';
import { ResolveBrowseSessionUseCase } from '@/server/lilka/browse-sessions/domain/use-cases/resolve-browse-session.use-case';
import { UpdateBrowseSessionUseCase } from '@/server/lilka/browse-sessions/domain/use-cases/update-browse-session.use-case';
import { BrowseCliAdapter } from '@/server/lilka/browse-sessions/outbound/adapters/browse-cli.adapter';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';

type BrowseToolArgs = {
  sessionId?: string;
  projectId?: string;
  agencyId?: string;
  agentId?: string;
  timeoutMs?: number;
};

const BROWSER_CLI_GROUP = 'browser_cli';

@Injectable()
export class BrowseCliToolsProvider {
  constructor(
    private readonly browseCli: BrowseCliAdapter,
    private readonly createSessionUseCase: CreateBrowseSessionUseCase,
    private readonly querySessionsUseCase: QueryBrowseSessionsUseCase,
    private readonly querySessionByIdUseCase: QueryBrowseSessionByIdUseCase,
    private readonly resolveSession: ResolveBrowseSessionUseCase,
    private readonly updateSession: UpdateBrowseSessionUseCase,
  ) {}

  build(): Record<string, ToolDefinition> {
    return {
      browse_create_session: this.createSession(),
      browse_list_sessions: this.listSessions(),
      browse_get_session: this.getSession(),
      browse_status: this.status(),
      browse_doctor: this.doctor(),
      browse_open: this.open(),
      browse_open_login_window: this.openLoginWindow(),
      browse_snapshot: this.snapshot(),
      browse_click: this.click(),
      browse_fill: this.fill(),
      browse_type: this.typeText(),
      browse_press: this.press(),
      browse_select: this.select(),
      browse_wait: this.wait(),
      browse_get_url: this.get('browse_get_url', 'url', 'Read the current page URL from the browse CLI session.'),
      browse_get_title: this.get('browse_get_title', 'title', 'Read the current page title from the browse CLI session.'),
      browse_get_text: this.get('browse_get_text', 'text', 'Read visible text from the page or a specific target in the browse CLI session.'),
      browse_get_markdown: this.get('browse_get_markdown', 'markdown', 'Read markdown-formatted page content from the browse CLI session.'),
      browse_get_html: this.get('browse_get_html', 'html', 'Read raw HTML from the page or a specific target in the browse CLI session.'),
      browse_screenshot: this.screenshot(),
      browse_tab_list: this.tab('browse_tab_list', 'list', 'List tabs in the active browse CLI session. Prefer stable target IDs from this output.'),
      browse_tab_new: this.tab('browse_tab_new', 'new', 'Open a new tab in the active browse CLI session and make it active.', true),
      browse_tab_switch: this.tab('browse_tab_switch', 'switch', 'Switch the active tab by index or stable target ID.', true),
      browse_tab_close: this.tab('browse_tab_close', 'close', 'Close a tab by target ID or close the active tab when target is omitted.'),
      browse_network_on: this.network(
        'browse_network_on',
        'on',
        'Start network capture for the active browse CLI session. This can capture cookies, authorization headers, and response bodies.',
      ),
      browse_network_off: this.network('browse_network_off', 'off', 'Stop network capture for the active browse CLI session.'),
      browse_network_path: this.network('browse_network_path', 'path', 'Return the local network capture directory for the active browse CLI session.'),
      browse_network_clear: this.network(
        'browse_network_clear',
        'clear',
        'Clear captured network request and response files for the active browse CLI session.',
      ),
      browse_skills_list: this.skills('browse_skills_list', 'list', 'List browse.sh browser automation skills available to the browse CLI.'),
      browse_skills_find: this.skills('browse_skills_find', 'find', 'Find browse.sh browser automation skills by slug, domain, title, tag, or task.', true),
      browse_skills_add: this.skills(
        'browse_skills_add',
        'add',
        'Install a browse.sh skill into the local browse CLI environment. This changes local CLI state.',
        true,
      ),
      browse_stop: this.stop(),
    };
  }

  private commonProperties(): Record<string, unknown> {
    return {
      sessionId: {
        type: 'string',
        description: 'Optional Lilka BrowseSession id. If omitted, Lilka resolves the default session for the current agent, agency, project, then user scope.',
      },
      projectId: { type: 'string', description: 'Injected project context. Usually omit this; the runtime supplies it when available.' },
      agencyId: { type: 'string', description: 'Injected agency context. Usually omit this; the runtime supplies it when available.' },
      agentId: { type: 'string', description: 'Injected agent context. Usually omit this; the runtime supplies it when available.' },
      timeoutMs: { type: 'number', description: 'Optional command timeout in milliseconds. Defaults to 30000.' },
    };
  }

  private status(): ToolDefinition {
    return this.define('browse_status', 'Show daemon and browser status for a persisted browse CLI session.', {}, async (args, signal) => {
      const session = await this.session(args);
      return this.browseCli.status(session, signal);
    });
  }

  private createSession(): ToolDefinition {
    return this.define(
      'browse_create_session',
      'Create and persist a named browse CLI browser session scoped to a user, project, agency, or agent. Use headed login later with browse_open_login_window, then reuse the same session headlessly.',
      {
        name: { type: 'string', description: 'Human readable session name, for example Gmail Principal or WhatsApp Suporte.' },
        scope: { type: 'string', enum: ['user', 'project', 'agency', 'agent'], description: 'Owner scope for the session.' },
        target: {
          type: 'string',
          enum: ['local', 'remote', 'auto-connect', 'cdp'],
          description: 'Browser target. local works without Browserbase; remote requires BROWSERBASE_API_KEY.',
        },
        headless: { type: 'boolean', description: 'Whether normal agent use should run headless. Login can still be opened headed.' },
        defaultForScope: { type: 'boolean', description: 'When true, this becomes the default session for its scope.' },
        refreshEnabled: { type: 'boolean', description: 'Whether Lilka should periodically refresh the session.' },
        refreshIntervalMinutes: { type: 'number', description: 'Refresh interval in minutes, 1 to 1440. Defaults to 30.' },
        refreshUrl: { type: 'string', description: 'Optional URL to open during refresh, for example https://mail.google.com.' },
        cdp: { type: 'string', description: 'CDP endpoint when target is cdp.' },
      },
      async (
        args: BrowseToolArgs & {
          name: string;
          scope: 'user' | 'project' | 'agency' | 'agent';
          target?: 'local' | 'remote' | 'auto-connect' | 'cdp';
          headless?: boolean;
          defaultForScope?: boolean;
          refreshEnabled?: boolean;
          refreshIntervalMinutes?: number;
          refreshUrl?: string;
          cdp?: string;
        },
      ) => {
        return this.createSessionUseCase.execute({
          name: args.name,
          scope: args.scope,
          projectId: args.scope === 'project' ? (args.projectId ?? null) : null,
          agencyId: args.scope === 'agency' ? (args.agencyId ?? null) : null,
          agentId: args.scope === 'agent' ? (args.agentId ?? null) : null,
          target: args.target,
          headless: args.headless,
          defaultForScope: args.defaultForScope,
          refreshEnabled: args.refreshEnabled,
          refreshIntervalMinutes: args.refreshIntervalMinutes,
          refreshUrl: args.refreshUrl,
          cdp: args.cdp,
        });
      },
      ['name', 'scope'],
    );
  }

  private listSessions(): ToolDefinition {
    return this.define(
      'browse_list_sessions',
      'List persisted browse CLI sessions. Use this before selecting a sessionId for browser automation or connector setup.',
      {
        scope: { type: 'string', enum: ['user', 'project', 'agency', 'agent'], description: 'Optional scope filter.' },
        status: { type: 'string', enum: ['created', 'starting', 'active', 'stopped', 'error', 'expired'], description: 'Optional status filter.' },
      },
      async (
        args: BrowseToolArgs & {
          scope?: 'user' | 'project' | 'agency' | 'agent';
          status?: 'created' | 'starting' | 'active' | 'stopped' | 'error' | 'expired';
        },
      ) => {
        return this.querySessionsUseCase.execute({
          scope: args.scope,
          status: args.status,
          projectId: args.projectId ?? undefined,
          agencyId: args.agencyId ?? undefined,
          agentId: args.agentId ?? undefined,
        });
      },
    );
  }

  private getSession(): ToolDefinition {
    return this.define(
      'browse_get_session',
      'Get details for a persisted browse CLI session by id, including CLI session name, scope, target, status, refresh settings, and last known URL.',
      { id: { type: 'string', description: 'BrowseSession id.' } },
      async (args: { id: string }) => {
        const session = await this.querySessionByIdUseCase.execute(args.id);
        if (!session) throw new Error(`Browse session "${args.id}" not found`);
        return session;
      },
      ['id'],
    );
  }

  private doctor(): ToolDefinition {
    return this.define(
      'browse_doctor',
      'Diagnose browse CLI installation, daemon, browser target, and Browserbase prerequisites.',
      {},
      async (_args, signal) => {
        return this.browseCli.doctor(signal);
      },
    );
  }

  private open(): ToolDefinition {
    return this.define(
      'browse_open',
      'Open a URL in a persisted browse CLI browser session. Use this for normal navigation after a session is created or selected.',
      {
        url: { type: 'string', description: 'URL to open. Include the protocol, for example https://mail.google.com.' },
        wait: { type: 'string', enum: ['load', 'domcontentloaded', 'networkidle'], description: 'Optional page load state to wait for.' },
      },
      async (args: BrowseToolArgs & { url: string; wait?: string }, signal) => {
        const session = await this.session(args);
        const result = await this.browseCli.open(session, args.url, { wait: args.wait, timeoutMs: args.timeoutMs }, signal);
        await this.updateSession.execute({ id: session.id, status: 'active', lastUrl: args.url, lastUsedAt: new Date() });
        return result;
      },
      ['url'],
    );
  }

  private openLoginWindow(): ToolDefinition {
    return this.define(
      'browse_open_login_window',
      'Open a URL in headed mode for manual user login, while preserving the same persisted browse CLI session for later headless agent use.',
      {
        url: { type: 'string', description: 'Login URL to open headed, such as https://mail.google.com or https://web.whatsapp.com.' },
        wait: { type: 'string', enum: ['load', 'domcontentloaded', 'networkidle'], description: 'Optional page load state to wait for.' },
      },
      async (args: BrowseToolArgs & { url: string; wait?: string }, signal) => {
        const session = await this.session(args);
        const result = await this.browseCli.open(session, args.url, { wait: args.wait, headed: true, timeoutMs: args.timeoutMs }, signal);
        await this.updateSession.execute({ id: session.id, status: 'active', headless: true, lastUrl: args.url, lastUsedAt: new Date() });
        return {
          ...result,
          nextStep: 'After the user finishes login in the headed browser, continue using this same session with headless browse_* tools.',
        };
      },
      ['url'],
    );
  }

  private snapshot(): ToolDefinition {
    return this.define(
      'browse_snapshot',
      'Return an accessibility snapshot with stable refs like @0-12. Use this before clicking or filling elements; it is more reliable than visual guessing.',
      {
        compact: { type: 'boolean', description: 'When true, returns the compact tree without ref maps.' },
        filter: { type: 'string', description: 'Optional text or /regex/ filter that keeps matching lines and ancestors.' },
        maxDepth: { type: 'number', description: 'Optional maximum accessibility tree depth.' },
      },
      async (args: BrowseToolArgs & { compact?: boolean; filter?: string; maxDepth?: number }, signal) => {
        const session = await this.session(args);
        const result = await this.browseCli.snapshot(session, args, signal);
        await this.updateSession.execute({
          id: session.id,
          status: 'active',
          lastSnapshotAt: new Date(),
          lastUsedAt: new Date(),
          metadata: { ...(session.metadata ?? {}), lastSnapshot: result.stdout.slice(0, 100_000) },
        });
        return result;
      },
    );
  }

  private click(): ToolDefinition {
    return this.define(
      'browse_click',
      'Click an element in the browse CLI session. Prefer snapshot refs like @0-12; CSS selectors and XPath are accepted when refs are unavailable.',
      { target: { type: 'string', description: 'Snapshot ref, CSS selector, or XPath to click.' } },
      async (args: BrowseToolArgs & { target: string }, signal) => {
        const session = await this.session(args);
        return this.withUsed(session, this.browseCli.click(session, args.target, signal));
      },
      ['target'],
    );
  }

  private fill(): ToolDefinition {
    return this.define(
      'browse_fill',
      'Fill an input element in the browse CLI session. Prefer snapshot refs from browse_snapshot.',
      {
        target: { type: 'string', description: 'Snapshot ref, CSS selector, or XPath of the input.' },
        value: { type: 'string', description: 'Value to fill.' },
        pressEnter: { type: 'boolean', description: 'Whether to press Enter after filling.' },
      },
      async (args: BrowseToolArgs & { target: string; value: string; pressEnter?: boolean }, signal) => {
        const session = await this.session(args);
        return this.withUsed(session, this.browseCli.fill(session, args.target, args.value, { pressEnter: args.pressEnter }, signal));
      },
      ['target', 'value'],
    );
  }

  private typeText(): ToolDefinition {
    return this.define(
      'browse_type',
      'Type text into the current focused element in the browse CLI session.',
      { text: { type: 'string', description: 'Text to type at the current focus.' } },
      async (args: BrowseToolArgs & { text: string }, signal) => {
        const session = await this.session(args);
        return this.withUsed(session, this.browseCli.type(session, args.text, signal));
      },
      ['text'],
    );
  }

  private press(): ToolDefinition {
    return this.define(
      'browse_press',
      'Press a keyboard key or chord in the browse CLI session, for example Enter, Escape, Meta+K, or Tab.',
      { key: { type: 'string', description: 'Key or chord to press.' } },
      async (args: BrowseToolArgs & { key: string }, signal) => {
        const session = await this.session(args);
        return this.withUsed(session, this.browseCli.press(session, args.key, signal));
      },
      ['key'],
    );
  }

  private select(): ToolDefinition {
    return this.define(
      'browse_select',
      'Select an option in a select element in the browse CLI session.',
      {
        target: { type: 'string', description: 'Snapshot ref, CSS selector, or XPath of the select element.' },
        value: { type: 'string', description: 'Visible label or option value.' },
        byValue: { type: 'boolean', description: 'When true, interpret value as the option value attribute.' },
      },
      async (args: BrowseToolArgs & { target: string; value: string; byValue?: boolean }, signal) => {
        const session = await this.session(args);
        return this.withUsed(session, this.browseCli.select(session, args.target, args.value, { byValue: args.byValue }, signal));
      },
      ['target', 'value'],
    );
  }

  private wait(): ToolDefinition {
    return this.define(
      'browse_wait',
      'Wait for page load, selector state, or a fixed timeout in the browse CLI session.',
      {
        kind: { type: 'string', enum: ['load', 'selector', 'timeout'], description: 'Wait kind.' },
        value: { type: 'string', description: 'Load state, selector target, or milliseconds depending on kind.' },
        state: { type: 'string', enum: ['visible', 'hidden', 'attached', 'detached'], description: 'Selector state when kind is selector.' },
      },
      async (args: BrowseToolArgs & { kind: 'load' | 'selector' | 'timeout'; value: string; state?: string }, signal) => {
        const session = await this.session(args);
        return this.withUsed(session, this.browseCli.wait(session, args.kind, args.value, { state: args.state, timeoutMs: args.timeoutMs }, signal));
      },
      ['kind', 'value'],
    );
  }

  private get(name: string, field: string, description: string): ToolDefinition {
    return this.define(
      name,
      description,
      { target: { type: 'string', description: 'Optional snapshot ref, CSS selector, XPath, or body for page-wide extraction.' } },
      async (args: BrowseToolArgs & { target?: string }, signal) => {
        const session = await this.session(args);
        return this.withUsed(session, this.browseCli.get(session, field, args.target, signal));
      },
    );
  }

  private screenshot(): ToolDefinition {
    return this.define(
      'browse_screenshot',
      'Capture a visual screenshot from the browse CLI session, including headless sessions. Use together with browse_snapshot when visual layout matters.',
      {
        fullPage: { type: 'boolean', description: 'Capture the full page instead of the viewport.' },
        type: { type: 'string', enum: ['png', 'jpeg'], description: 'Image type. Defaults to png.' },
        quality: { type: 'number', description: 'JPEG quality when type is jpeg.' },
      },
      async (args: BrowseToolArgs & { fullPage?: boolean; type?: 'png' | 'jpeg'; quality?: number }, signal) => {
        const session = await this.session(args);
        const result = await this.browseCli.screenshot(session, args, signal);
        await this.updateSession.execute({
          id: session.id,
          status: 'active',
          lastScreenshotAt: new Date(),
          lastUsedAt: new Date(),
          metadata: { ...(session.metadata ?? {}), lastScreenshotPath: result.path },
        });
        return result;
      },
      [],
      ({ output }) => {
        const result = output as { type: string; mimeType: string; data: string };
        return {
          type: 'content',
          value: [{ type: 'file-data', data: result.data, mediaType: result.mimeType }],
        };
      },
    );
  }

  private tab(name: string, action: 'list' | 'new' | 'switch' | 'close', description: string, requiresValue = false): ToolDefinition {
    return this.define(
      name,
      description,
      { value: { type: 'string', description: 'URL, tab index, or target ID depending on the tab action.' } },
      async (args: BrowseToolArgs & { value?: string }, signal) => {
        const session = await this.session(args);
        return this.withUsed(session, this.browseCli.tab(session, action, args.value, signal));
      },
      requiresValue ? ['value'] : [],
    );
  }

  private network(name: string, action: 'on' | 'off' | 'path' | 'clear', description: string): ToolDefinition {
    return this.define(name, description, {}, async (args, signal) => {
      const session = await this.session(args);
      return this.withUsed(session, this.browseCli.network(session, action, signal));
    });
  }

  private skills(name: string, action: 'list' | 'find' | 'add', description: string, requiresQuery = false): ToolDefinition {
    return this.define(
      name,
      description,
      { query: { type: 'string', description: 'Skill search query or skill slug depending on the action.' } },
      async (args: { query?: string }, signal) => this.browseCli.skills(action, args.query, signal),
      requiresQuery ? ['query'] : [],
    );
  }

  private stop(): ToolDefinition {
    return this.define(
      'browse_stop',
      'Stop the daemon/browser for a persisted browse CLI session and mark the Lilka session stopped.',
      {},
      async (args, signal) => {
        const session = await this.session(args);
        const result = await this.browseCli.stop(session, signal);
        await this.updateSession.execute({ id: session.id, status: 'stopped', lastUsedAt: new Date() });
        return result;
      },
    );
  }

  private define(
    name: string,
    description: string,
    properties: Record<string, unknown>,
    execute: ToolDefinition['execute'],
    required: string[] = [],
    toModelOutput?: ToolDefinition['toModelOutput'],
  ): ToolDefinition {
    return {
      name,
      description,
      group: BROWSER_CLI_GROUP,
      parametersSchema: {
        type: 'object',
        properties: { ...this.commonProperties(), ...properties },
        required,
      },
      execute: execute as NonNullable<ToolDefinition['execute']>,
      ...(toModelOutput ? { toModelOutput } : {}),
    };
  }

  private async session(args: BrowseToolArgs): Promise<BrowseSessionEntity> {
    return this.resolveSession.execute({
      sessionId: args.sessionId ?? null,
      context: {
        projectId: args.projectId ?? null,
        agencyId: args.agencyId ?? null,
        agentId: args.agentId ?? null,
      },
    });
  }

  private async withUsed(session: BrowseSessionEntity, result: Promise<unknown>): Promise<unknown> {
    const output = await result;
    await this.updateSession.execute({ id: session.id, status: 'active', lastUsedAt: new Date() });
    return output;
  }
}
