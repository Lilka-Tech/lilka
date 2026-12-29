import type { WorkBrowserTreeNode } from './workBrowserFavoritesStorage';

export type WorkBrowserUserAgentMode = 'chrome_compatible' | 'electron_default' | 'custom';

export type WorkBrowserImportSourceId = 'dia' | 'chrome' | 'firefox' | 'safari' | 'lilka_project' | 'file';

export type WorkBrowserAuditCategory = 'cookies' | 'storage' | 'auth_tokens' | 'network' | 'console' | 'eval' | 'fetch' | 'navigation' | 'dom' | 'profile';

export type WorkBrowserLastImportSummary = {
  source: WorkBrowserImportSourceId;
  sourceLabel: string;
  profileName: string;
  importedAt: string;
  cookies: number;
  bookmarks: number;
  history: number;
  localStorageOrigins: number;
};

export type WorkBrowserProfileConfig = {
  projectId: string;
  label: string;
  userAgentMode: WorkBrowserUserAgentMode;
  customUserAgent: string;
  defaultHeaders: Record<string, string>;
  agentAccessPaused: boolean;
  blockedAgentDomains: string[];
  autofillEnabled: boolean;
  lastImport: WorkBrowserLastImportSummary | null;
  updatedAt: string;
};

export type WorkBrowserProfilePatch = Partial<
  Pick<
    WorkBrowserProfileConfig,
    'label' | 'userAgentMode' | 'customUserAgent' | 'defaultHeaders' | 'agentAccessPaused' | 'blockedAgentDomains' | 'autofillEnabled'
  >
>;

export type WorkBrowserHistoryEntry = {
  url: string;
  title: string;
  visitCount: number;
  lastVisitedAt: number;
};

export type WorkBrowserAuditEntry = {
  id: string;
  timestamp: string;
  command: string;
  category: WorkBrowserAuditCategory;
  tabId?: string;
  domain?: string;
  ok: boolean;
  code?: string;
  summary: string;
};

export type WorkBrowserCookieRecord = {
  domain: string;
  name: string;
  value: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  session: boolean;
  sameSite?: 'unspecified' | 'no_restriction' | 'lax' | 'strict';
  expirationDate?: number;
};

export type WorkBrowserProfileStats = {
  projectId: string;
  partition: string;
  storagePath: string | null;
  diskBytes: number;
  cookieCount: number;
  domainCount: number;
  topDomains: Array<{ domain: string; cookies: number }>;
  historyCount: number;
  auditCount: number;
  activeTabCount: number;
  pendingLocalStorageOrigins: number;
};

export type WorkBrowserClearScope = {
  cookies?: boolean;
  cache?: boolean;
  storage?: boolean;
  history?: boolean;
  audit?: boolean;
  all?: boolean;
};

export type DetectedExternalBrowserProfile = {
  id: string;
  name: string;
  path: string;
  emailHint?: string;
  isDefault?: boolean;
};

export type DetectedExternalBrowserSource = {
  browserId: Exclude<WorkBrowserImportSourceId, 'file'>;
  displayName: string;
  available: boolean;
  accessStatus: 'ready' | 'needs_full_disk_access' | 'not_installed';
  accessDetail?: string;
  keychainPromptExpected?: boolean;
  profiles: DetectedExternalBrowserProfile[];
};

export type BrowserImportSelection = {
  cookies: boolean;
  bookmarks: boolean;
  history: boolean;
  localStorage: boolean;
  domainFilter?: string[];
  includeExpiredCookies?: boolean;
};

export type BrowserImportPreview = {
  browserId: Exclude<WorkBrowserImportSourceId, 'file'>;
  profileId: string;
  profileName: string;
  cookieCount: number;
  bookmarkCount: number;
  historyCount: number;
  localStorageOriginCount: number;
  domains: Array<{ domain: string; cookies: number; localStorageKeys: number }>;
  warnings: string[];
  accessStatus: 'ready' | 'needs_full_disk_access' | 'keychain_denied' | 'error';
};

export type BrowserImportResult = {
  ok: boolean;
  source: WorkBrowserImportSourceId;
  profileName: string;
  importedCookies: number;
  skippedCookies: number;
  importedBookmarks: number;
  importedHistory: number;
  importedLocalStorageOrigins: number;
  bookmarksTree: WorkBrowserTreeNode[];
  warnings: string[];
  accessStatus?: 'ready' | 'needs_full_disk_access' | 'keychain_denied' | 'error';
  error?: string;
};

export type BrowserFileImportKind = 'cookies_json' | 'cookies_netscape' | 'bookmarks_html' | 'local_storage_json' | 'auto';
