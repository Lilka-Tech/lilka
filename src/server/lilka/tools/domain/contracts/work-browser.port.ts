export type WorkBrowserTabSummary = {
  tabId: string;
  url: string;
  title: string;
  active: boolean;
};

export abstract class WorkBrowserPort {
  abstract isAvailable(): boolean;

  abstract listTabs(projectId: string): Promise<{ tabs: WorkBrowserTabSummary[] }>;

  abstract openTab(projectId: string, url: string, activate?: boolean): Promise<{ accepted: boolean }>;

  abstract focusTab(projectId: string, tabId: string): Promise<{ accepted: boolean }>;

  abstract navigate(projectId: string, url: string, tabId?: string): Promise<{ url: string }>;

  abstract screenshot(
    projectId: string,
    options?: { tabId?: string; annotate?: boolean },
  ): Promise<{ mimeType: string; dataUrl: string; annotated?: boolean }>;

  abstract snapshot(
    projectId: string,
    options?: { tabId?: string; interactive?: boolean; selector?: string; previousTree?: string },
  ): Promise<{ tree: string; url: string; title: string; refs?: string[]; diff?: string }>;

  abstract click(projectId: string, ref: string, tabId?: string): Promise<{ clicked: string }>;

  abstract type(projectId: string, ref: string, text: string, options?: { tabId?: string; submit?: boolean }): Promise<{ typed: string }>;

  abstract listPageTools(projectId: string, tabId?: string): Promise<unknown>;

  abstract callPageTool(
    projectId: string,
    name: string,
    args: Record<string, unknown>,
    options?: { tabId?: string; confirm?: boolean },
  ): Promise<unknown>;
}
