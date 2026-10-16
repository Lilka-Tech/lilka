export const WORK_BROWSER_READ_TOOLS = [
  'work_browser_list_tabs',
  'work_browser_snapshot',
  'work_browser_screenshot',
  'work_browser_list_page_tools',
] as const;

export const WORK_BROWSER_ACTUATION_TOOLS = [
  'work_browser_open_tab',
  'work_browser_focus_tab',
  'work_browser_navigate',
  'work_browser_click',
  'work_browser_type',
  'work_browser_call_page_tool',
] as const;

export type WorkBrowserReadTool = (typeof WORK_BROWSER_READ_TOOLS)[number];
export type WorkBrowserActuationTool = (typeof WORK_BROWSER_ACTUATION_TOOLS)[number];
