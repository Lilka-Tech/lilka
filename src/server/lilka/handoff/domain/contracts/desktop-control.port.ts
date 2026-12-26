export interface DesktopBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface DesktopAppInfo {
  readonly name: string;
  readonly bundleId?: string | null;
  readonly pid?: number | null;
  readonly active?: boolean;
}

export interface DesktopWindowInfo {
  readonly id?: string | number;
  readonly title: string;
  readonly app?: string;
  readonly bounds?: DesktopBounds;
  readonly focused?: boolean;
}

export interface DesktopAxElement {
  readonly id: string;
  readonly role: string;
  readonly title?: string;
  readonly label?: string;
  readonly value?: string;
  readonly description?: string;
  readonly enabled?: boolean;
  readonly focused?: boolean;
  readonly bounds?: DesktopBounds;
}

export interface DesktopAppState {
  readonly app?: string;
  readonly bundleId?: string | null;
  readonly windowTitle?: string | null;
  readonly elements: DesktopAxElement[];
  readonly rawText: string;
  readonly screenshotBase64?: string | null;
  readonly screenshotMimeType?: string | null;
  readonly width?: number;
  readonly height?: number;
}

export interface DesktopActionResult {
  readonly ok: boolean;
  readonly rawText?: string;
  readonly data?: unknown;
  readonly error?: string;
}

export interface DesktopHealthProbe {
  readonly ok: boolean;
  readonly mode: 'registered_mcp' | 'managed_stdio' | 'unconfigured';
  readonly pid: number | null;
  readonly appCount: number;
  readonly tools: string[];
  readonly error?: string;
}

export interface DesktopControlCallOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export interface DesktopControlRuntimeConfig {
  readonly mcpServerId?: string | null;
  readonly mcpCommandOverride?: string | null;
}

export abstract class DesktopControlPort {
  abstract configure?(config: DesktopControlRuntimeConfig): void;
  abstract listApps(options?: DesktopControlCallOptions): Promise<DesktopAppInfo[]>;
  abstract listWindows(params?: { app?: string }, options?: DesktopControlCallOptions): Promise<DesktopWindowInfo[]>;
  abstract query(
    params: { app?: string; windowId?: string | number; text?: string; role?: string; limit?: number },
    options?: DesktopControlCallOptions,
  ): Promise<DesktopAxElement[]>;
  abstract getAppState(
    params?: { app?: string; windowId?: string | number; includeScreenshot?: boolean },
    options?: DesktopControlCallOptions,
  ): Promise<DesktopAppState>;
  abstract click(
    params: { elementId?: string; x?: number; y?: number; app?: string; windowId?: string | number; clicks?: number; button?: 'left' | 'right' },
    options?: DesktopControlCallOptions,
  ): Promise<DesktopActionResult>;
  abstract performSecondaryAction(
    params: { elementId?: string; x?: number; y?: number; app?: string; windowId?: string | number },
    options?: DesktopControlCallOptions,
  ): Promise<DesktopActionResult>;
  abstract scroll(
    params: { elementId?: string; x?: number; y?: number; deltaX?: number; deltaY?: number; app?: string },
    options?: DesktopControlCallOptions,
  ): Promise<DesktopActionResult>;
  abstract drag(
    params: { startX: number; startY: number; endX: number; endY: number; app?: string },
    options?: DesktopControlCallOptions,
  ): Promise<DesktopActionResult>;
  abstract typeText(params: { text: string; app?: string; elementId?: string }, options?: DesktopControlCallOptions): Promise<DesktopActionResult>;
  abstract pressKey(params: { key: string; modifiers?: string[]; app?: string }, options?: DesktopControlCallOptions): Promise<DesktopActionResult>;
  abstract setValue(params: { elementId?: string; text: string; app?: string }, options?: DesktopControlCallOptions): Promise<DesktopActionResult>;
  abstract selectText(
    params: { elementId?: string; text?: string; cursorMode?: 'select' | 'before' | 'after'; app?: string },
    options?: DesktopControlCallOptions,
  ): Promise<DesktopActionResult>;
  abstract getManagedServerPid(): number | null;
  abstract probeHealth(options?: DesktopControlCallOptions): Promise<DesktopHealthProbe>;
  abstract dispose(): Promise<void>;
}
