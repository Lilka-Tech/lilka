export const WORK_BROWSER_READ_TOOLS = [
  'work_browser_list_tabs',
  'work_browser_snapshot',
  'work_browser_get_html',
  'work_browser_query_elements',
  'work_browser_screenshot',
  'work_browser_screenshot_diff',
  'work_browser_list_page_tools',
  'work_browser_get_profile_info',
  'work_browser_network_requests',
  'work_browser_console_logs',
  'work_browser_downloads',
] as const;

export const WORK_BROWSER_SESSION_AUTH_TOOLS = ['work_browser_get_cookies', 'work_browser_get_storage', 'work_browser_extract_auth_tokens'] as const;

export const WORK_BROWSER_ACTUATION_TOOLS = [
  'work_browser_execute',
  'work_browser_open_tab',
  'work_browser_focus_tab',
  'work_browser_close_tab',
  'work_browser_navigate',
  'work_browser_reload',
  'work_browser_go_back',
  'work_browser_go_forward',
  'work_browser_click',
  'work_browser_hover',
  'work_browser_type',
  'work_browser_check',
  'work_browser_drag',
  'work_browser_mouse',
  'work_browser_press_key',
  'work_browser_scroll',
  'work_browser_select_option',
  'work_browser_upload_files',
  'work_browser_dialog',
  'work_browser_wait_for',
  'work_browser_emulate',
  'work_browser_network_capture',
  'work_browser_print_pdf',
  'work_browser_handoff',
  'work_browser_demonstrate',
  'work_browser_call_page_tool',
  'work_browser_set_cookie',
  'work_browser_delete_cookies',
  'work_browser_set_storage',
  'work_browser_session_fetch',
  'work_browser_evaluate',
] as const;

export const WORK_BROWSER_ALL_TOOLS = [...WORK_BROWSER_READ_TOOLS, ...WORK_BROWSER_SESSION_AUTH_TOOLS, ...WORK_BROWSER_ACTUATION_TOOLS] as const;

export type WorkBrowserReadTool = (typeof WORK_BROWSER_READ_TOOLS)[number];
export type WorkBrowserSessionAuthTool = (typeof WORK_BROWSER_SESSION_AUTH_TOOLS)[number];
export type WorkBrowserActuationTool = (typeof WORK_BROWSER_ACTUATION_TOOLS)[number];
export type WorkBrowserToolName = (typeof WORK_BROWSER_ALL_TOOLS)[number];
