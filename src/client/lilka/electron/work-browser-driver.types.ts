import type { WorkBrowserBridgeCommand, WorkBrowserBridgeResult, WorkBrowserHost } from './work-browser-bridge.types';

export type WorkBrowserWaitUntil = 'commit' | 'domcontentloaded' | 'load' | 'networkidle';

export type WorkBrowserTarget = {
  ref?: string;
  selector?: string;
  role?: string;
  name?: string;
  exact?: boolean;
  text?: string;
  label?: string;
  placeholder?: string;
  testId?: string;
  altText?: string;
  title?: string;
  nth?: number;
  frame?: string | string[];
  x?: number;
  y?: number;
  strict?: boolean;
};

export type WorkBrowserTabOptions = {
  alias?: string;
  group?: string;
  readOnly?: boolean;
  allowedOrigins?: string[];
  keepOpen?: boolean;
  background?: boolean;
};

export type WorkBrowserDriverCapabilities = {
  cdp: boolean;
  httpOnlyCookies: boolean;
  sessionFetch: boolean;
  handoff: boolean;
  demonstrate: boolean;
  emulation: boolean;
  pdf: boolean;
  frames: boolean;
};

export interface WorkBrowserDriver {
  readonly id: string;
  readonly displayName: string;
  readonly capabilities: WorkBrowserDriverCapabilities;
  execute(host: WorkBrowserHost, command: WorkBrowserBridgeCommand): Promise<WorkBrowserBridgeResult>;
}

const drivers = new Map<string, WorkBrowserDriver>();
const DEFAULT_DRIVER_ID = 'electron';

export function registerWorkBrowserDriver(driver: WorkBrowserDriver): void {
  drivers.set(driver.id, driver);
}

export function unregisterWorkBrowserDriver(driverId: string): void {
  drivers.delete(driverId);
}

export function resolveWorkBrowserDriver(driverId?: string): WorkBrowserDriver | null {
  const id = driverId?.trim() || DEFAULT_DRIVER_ID;
  return drivers.get(id) ?? null;
}

export function listWorkBrowserDrivers(): Array<{
  id: string;
  displayName: string;
  capabilities: WorkBrowserDriverCapabilities;
}> {
  return [...drivers.values()].map((driver) => ({
    id: driver.id,
    displayName: driver.displayName,
    capabilities: { ...driver.capabilities },
  }));
}
