import { promisify } from 'node:util';
import { InputService, type OverlaySink, type RobotLike } from './input/input.service';
import type { AccessibilityProvider } from './perception/accessibility.provider';
import { MacAccessibilityProvider } from './perception/mac-accessibility.provider';
import { PerceptionService } from './perception/perception.service';
import { WindowsAccessibilityProvider } from './perception/windows-accessibility.provider';
import { type ComputerUsePlatform, detectPlatform } from './platform';

type ExecAsync = (command: string, options?: { timeout?: number }) => Promise<{ stdout: string; stderr: string }>;
type ExecFileAsync = (file: string, args: string[], options?: { timeout?: number }) => Promise<{ stdout: string; stderr: string }>;

/**
 * Assembles the platform-appropriate perception and input services. Native
 * dependencies (`@jitsi/robotjs`, `node:child_process`) are resolved lazily so
 * importing this module never crashes when the addon is missing, and tests can
 * inject fakes.
 */
export class ComputerUseServiceFactory {
  constructor(
    private readonly platform: ComputerUsePlatform = detectPlatform(),
    private readonly overrides: {
      robot?: RobotLike;
      execAsync?: ExecAsync;
      execFileAsync?: ExecFileAsync;
    } = {},
  ) {}

  private get execAsync(): ExecAsync {
    return this.overrides.execAsync ?? (promisify(require('node:child_process').exec) as ExecAsync);
  }

  private get execFileAsync(): ExecFileAsync {
    return this.overrides.execFileAsync ?? (promisify(require('node:child_process').execFile) as ExecFileAsync);
  }

  private get robot(): RobotLike {
    return this.overrides.robot ?? (require('@jitsi/robotjs') as RobotLike);
  }

  createAccessibilityProvider(): AccessibilityProvider {
    if (this.platform === 'windows') {
      return new WindowsAccessibilityProvider(this.execFileAsync);
    }
    // macOS (and unsupported, which will surface a graceful error at call time).
    return new MacAccessibilityProvider(this.execAsync);
  }

  createPerceptionService(): PerceptionService {
    return new PerceptionService(this.platform, this.execFileAsync, this.createAccessibilityProvider());
  }

  createInputService(overlay: OverlaySink = {}): InputService {
    return new InputService(this.robot, overlay);
  }

  get resolvedPlatform(): ComputerUsePlatform {
    return this.platform;
  }
}
