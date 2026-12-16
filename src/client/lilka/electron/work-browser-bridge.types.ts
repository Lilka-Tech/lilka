import type { WorkBrowserCollabMode } from './work-browser-collab';
import type { WorkBrowserTarget, WorkBrowserWaitUntil } from './work-browser-driver.types';
import type { WorkBrowserEmulateOptions } from './work-browser-emulation';
import type { ModifierKeyName, MouseButtonName } from './work-browser-interaction';
import type { WorkBrowserHtmlFormat } from './work-browser-reader';
import type { WorkBrowserSnapshotMode } from './work-browser-snapshot';
import type { WorkBrowserImageFormat } from './work-browser-visual';

export type WorkBrowserBridgeCommand =
  | { command: 'driver_status'; projectId: string; driverId?: string }
  | { command: 'list_tabs'; projectId: string; group?: string; driverId?: string }
  | { command: 'navigate'; projectId: string; tabId?: string; url: string; waitUntil?: WorkBrowserWaitUntil; timeoutMs?: number; driverId?: string }
  | {
      command: 'screenshot';
      projectId: string;
      tabId?: string;
      annotate?: boolean;
      fullPage?: boolean;
      selector?: string;
      ref?: string;
      format?: WorkBrowserImageFormat;
      quality?: number;
      maxWidth?: number;
      savePath?: string;
      driverId?: string;
    }
  | {
      command: 'screenshot_diff';
      projectId: string;
      tabId?: string;
      baselineId?: string;
      baselinePath?: string;
      currentId?: string;
      fullPage?: boolean;
      threshold?: number;
      savePath?: string;
      driverId?: string;
    }
  | {
      command: 'print_pdf';
      projectId: string;
      tabId?: string;
      landscape?: boolean;
      printBackground?: boolean;
      scale?: number;
      pageRanges?: string;
      preferCSSPageSize?: boolean;
      savePath?: string;
      driverId?: string;
    }
  | {
      command: 'open_tab';
      projectId: string;
      url: string;
      activate?: boolean;
      id?: string;
      group?: string;
      readOnly?: boolean;
      allowedOrigins?: string[];
      keepOpen?: boolean;
      background?: boolean;
      waitUntil?: WorkBrowserWaitUntil;
      timeoutMs?: number;
      driverId?: string;
    }
  | { command: 'focus_tab'; projectId: string; tabId: string; driverId?: string }
  | { command: 'close_tab'; projectId: string; tabId?: string; tabs?: string[]; group?: string; driverId?: string }
  | { command: 'reload'; projectId: string; tabId?: string; ignoreCache?: boolean; waitUntil?: WorkBrowserWaitUntil; driverId?: string }
  | { command: 'go_back'; projectId: string; tabId?: string; driverId?: string }
  | { command: 'go_forward'; projectId: string; tabId?: string; driverId?: string }
  | {
      command: 'snapshot';
      projectId: string;
      tabId?: string;
      interactive?: boolean;
      selector?: string;
      within?: string;
      find?: string;
      mode?: WorkBrowserSnapshotMode;
      maxNodes?: number;
      includeIframes?: boolean;
      previousTree?: string;
      diff?: boolean;
      delta?: boolean;
      driverId?: string;
    }
  | {
      command: 'get_html';
      projectId: string;
      tabId?: string;
      selector?: string;
      ref?: string;
      format?: WorkBrowserHtmlFormat;
      stripScriptsAndStyles?: boolean;
      maxChars?: number;
      offset?: number;
      driverId?: string;
    }
  | {
      command: 'query_elements';
      projectId: string;
      tabId?: string;
      selector?: string;
      ref?: string;
      role?: string;
      text?: string;
      limit?: number;
      includeHtml?: boolean;
      styles?: string[];
      driverId?: string;
    }
  | {
      command: 'click';
      projectId: string;
      tabId?: string;
      ref?: string;
      selector?: string;
      target?: WorkBrowserTarget;
      button?: MouseButtonName;
      clickCount?: number;
      modifiers?: ModifierKeyName[];
      position?: { x: number; y: number };
      force?: boolean;
      timeoutMs?: number;
      driverId?: string;
    }
  | {
      command: 'hover';
      projectId: string;
      tabId?: string;
      ref?: string;
      selector?: string;
      target?: WorkBrowserTarget;
      timeoutMs?: number;
      driverId?: string;
    }
  | {
      command: 'type';
      projectId: string;
      tabId?: string;
      ref?: string;
      selector?: string;
      target?: WorkBrowserTarget;
      text: string;
      submit?: boolean;
      clearFirst?: boolean;
      sequential?: boolean;
      delayMs?: number;
      timeoutMs?: number;
      driverId?: string;
    }
  | {
      command: 'check';
      projectId: string;
      tabId?: string;
      ref?: string;
      selector?: string;
      target?: WorkBrowserTarget;
      checked?: boolean;
      timeoutMs?: number;
      driverId?: string;
    }
  | {
      command: 'drag';
      projectId: string;
      tabId?: string;
      source: WorkBrowserTarget;
      target: WorkBrowserTarget;
      steps?: number;
      timeoutMs?: number;
      driverId?: string;
    }
  | {
      command: 'mouse';
      projectId: string;
      tabId?: string;
      action: 'move' | 'down' | 'up' | 'click' | 'dblclick' | 'wheel';
      x: number;
      y: number;
      button?: MouseButtonName;
      deltaX?: number;
      deltaY?: number;
      modifiers?: ModifierKeyName[];
      driverId?: string;
    }
  | {
      command: 'upload_files';
      projectId: string;
      tabId?: string;
      ref?: string;
      selector?: string;
      target?: WorkBrowserTarget;
      files: string[];
      timeoutMs?: number;
      driverId?: string;
    }
  | {
      command: 'dialog';
      projectId: string;
      tabId?: string;
      action: 'status' | 'accept' | 'dismiss';
      promptText?: string;
      next?: boolean;
      driverId?: string;
    }
  | { command: 'downloads'; projectId: string; limit?: number; driverId?: string }
  | { command: 'press_key'; projectId: string; tabId?: string; key: string; modifiers?: ModifierKeyName[]; driverId?: string }
  | {
      command: 'scroll';
      projectId: string;
      tabId?: string;
      direction?: 'up' | 'down' | 'left' | 'right' | 'top' | 'bottom';
      amount?: number;
      ref?: string;
      selector?: string;
      target?: WorkBrowserTarget;
      deltaX?: number;
      deltaY?: number;
      wheel?: boolean;
      driverId?: string;
    }
  | {
      command: 'select_option';
      projectId: string;
      tabId?: string;
      ref?: string;
      selector?: string;
      target?: WorkBrowserTarget;
      value?: string;
      label?: string;
      index?: number;
      values?: string[];
      timeoutMs?: number;
      driverId?: string;
    }
  | {
      command: 'wait_for';
      projectId: string;
      tabId?: string;
      selector?: string;
      text?: string;
      urlIncludes?: string;
      hidden?: boolean;
      loadState?: WorkBrowserWaitUntil;
      fn?: string;
      timeoutMs?: number;
      driverId?: string;
    }
  | ({ command: 'emulate'; projectId: string; tabId?: string; driverId?: string } & WorkBrowserEmulateOptions)
  | {
      command: 'network_capture';
      projectId: string;
      tabId?: string;
      action: 'start' | 'status' | 'stop' | 'get_body';
      urlPattern?: string;
      method?: string;
      status?: number;
      includeAuthHeaders?: boolean;
      clear?: boolean;
      limit?: number;
      requestId?: string;
      maxBytes?: number;
      driverId?: string;
    }
  | { command: 'get_tab_state'; projectId: string; tabId?: string; driverId?: string }
  | { command: 'set_tab_state'; projectId: string; tabId?: string; state: Record<string, unknown>; driverId?: string }
  | { command: 'page_events'; projectId: string; tabId?: string; driverId?: string }
  | { command: 'start_collab'; projectId: string; tabId?: string; mode: WorkBrowserCollabMode; message: string; timeoutMs?: number; driverId?: string }
  | { command: 'poll_collab'; projectId: string; collabId: string; waitMs?: number; driverId?: string }
  | { command: 'cancel_collab'; projectId: string; collabId?: string; driverId?: string }
  | { command: 'list_page_tools'; projectId: string; tabId?: string; driverId?: string }
  | {
      command: 'call_page_tool';
      projectId: string;
      tabId?: string;
      name: string;
      arguments?: Record<string, unknown>;
      confirm?: boolean;
      driverId?: string;
    }
  | { command: 'get_profile_info'; projectId: string; driverId?: string }
  | {
      command: 'get_cookies';
      projectId: string;
      url?: string;
      domain?: string;
      name?: string;
      includeHttpOnly?: boolean;
      includeValues?: boolean;
      driverId?: string;
    }
  | {
      command: 'set_cookie';
      projectId: string;
      url?: string;
      domain?: string;
      name: string;
      value: string;
      path?: string;
      secure?: boolean;
      httpOnly?: boolean;
      sameSite?: 'unspecified' | 'no_restriction' | 'lax' | 'strict';
      expirationDate?: number;
      driverId?: string;
    }
  | { command: 'delete_cookies'; projectId: string; url?: string; domain?: string; name?: string; driverId?: string }
  | { command: 'get_storage'; projectId: string; tabId?: string; area?: 'local' | 'session' | 'both'; keys?: string[]; pattern?: string; driverId?: string }
  | {
      command: 'set_storage';
      projectId: string;
      tabId?: string;
      area?: 'local' | 'session';
      action?: 'set' | 'remove' | 'clear';
      entries?: Record<string, string>;
      removeKeys?: string[];
      driverId?: string;
    }
  | {
      command: 'extract_auth_tokens';
      projectId: string;
      tabId?: string;
      url?: string;
      domain?: string;
      includeValues?: boolean;
      sources?: Array<'cookie' | 'localStorage' | 'sessionStorage' | 'network_header'>;
      driverId?: string;
    }
  | {
      command: 'session_fetch';
      projectId: string;
      url: string;
      method?: string;
      headers?: Record<string, string>;
      body?: string;
      timeoutMs?: number;
      driverId?: string;
    }
  | {
      command: 'network_requests';
      projectId: string;
      urlPattern?: string;
      method?: string;
      status?: number;
      includeAuthHeaders?: boolean;
      limit?: number;
      driverId?: string;
    }
  | { command: 'console_logs'; projectId: string; tabId?: string; level?: 'verbose' | 'info' | 'warning' | 'error'; limit?: number; driverId?: string }
  | { command: 'evaluate'; projectId: string; tabId?: string; expression: string; timeoutMs?: number; driverId?: string }
  | { command: 'delete_profile'; projectId: string; driverId?: string };

export const WORK_BROWSER_BRIDGE_ERROR = {
  NO_TAB: 'no_tab',
  STALE_WEBCONTENTS: 'stale_webcontents',
  BRIDGE_UNAVAILABLE: 'bridge_unavailable',
  EXECUTION_FAILED: 'execution_failed',
  STALE_REF: 'stale_ref',
  TARGET_NOT_EDITABLE: 'target_not_editable',
  TARGET_DISABLED: 'target_disabled',
  ELEMENT_NOT_FOUND: 'element_not_found',
  STRICT_MODE_VIOLATION: 'strict_mode_violation',
  TARGET_NOT_VISIBLE: 'target_not_visible',
  TAB_READ_ONLY: 'tab_read_only',
  ORIGIN_NOT_ALLOWED: 'origin_not_allowed',
  DIALOG_OPEN: 'dialog_open',
  HANDOFF_CANCELLED: 'handoff_cancelled',
  HANDOFF_TIMEOUT: 'handoff_timeout',
  CDP_UNAVAILABLE: 'cdp_unavailable',
  WEBMCP_CONFIRM_REQUIRED: 'webmcp_confirm_required',
  AGENT_ACCESS_PAUSED: 'agent_access_paused',
  DOMAIN_BLOCKED_BY_POLICY: 'domain_blocked_by_policy',
} as const;

export type WorkBrowserBridgeErrorCode = (typeof WORK_BROWSER_BRIDGE_ERROR)[keyof typeof WORK_BROWSER_BRIDGE_ERROR] | 'unknown_command';

export type WorkBrowserBridgeResult = { ok: true; data: unknown } | { ok: false; error: string; code: WorkBrowserBridgeErrorCode };

export type WorkBrowserHost = {
  notifyRenderer: (channel: string, payload: Record<string, unknown>) => void;
  supportsAutoBoot?: boolean;
  recordAudit?: boolean;
  profileBaseDir?: string;
};
