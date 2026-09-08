import { promisify } from 'node:util';
import { InputService, type OverlaySink } from './input/input.service';
import { GlobalRobotStrategy, type InputStrategy, type RobotLike } from './input/input.strategy';
import { createPgrepPidResolver } from './input/pid-resolver';
import { type PidResolver, type StrategyLogger, TargetedMacStrategy } from './input/targeted-mac.strategy';
import { type ComputerUseNative, loadComputerUseNative } from './native/mac-input.loader';
import type { AccessibilityProvider } from './perception/accessibility.provider';
import { MacAccessibilityProvider } from './perception/mac-accessibility.provider';
import { PerceptionService } from './perception/perception.service';
import { WindowsAccessibilityProvider } from './perception/windows-accessibility.provider';
import { type ComputerUsePlatform, detectPlatform } from './platform';

type ExecAsync = (command: string, options?: { timeout?: number }) => Promise<{ stdout: string; stderr: string }>;
type ExecFileAsync = (file: string, args: string[], options?: { timeout?: number }) => Promise<{ stdout: string; stderr: string }>;

/** Whether the resolved input strategy actuates in the background by default. */
export type InputCapability = 'targeted-macos' | 'global';

/**
 * Default structured logger for input-strategy decisions/degradations. Emits a
 * single JSON line to stderr only when `LILKA_COMPUTER_USE_DEBUG` is set, so
 * production stays quiet by default but the degradation path is observable when
 * diagnosing why a cursor moved (foreground-fallback) or an AX press was used.
 * Callers can inject their own `logger` (e.g. nestjs-pino) via overrides.
 */
const defaultStrategyLogger: StrategyLogger = (event) => {
  if (process.env.LILKA_COMPUTER_USE_DEBUG !== 'true') return;
  try {
    process.stderr.write(`${JSON.stringify({ scope: 'computer-use.input', ...event })}\n`);
  } catch {
    // Never let logging break actuation.
  }
};

/**
 * Assembles the platform-appropriate perception and input services. Native
 * dependencies (`@jitsi/robotjs`, `node:child_process`, the computer-use addon)
 * are resolved lazily so importing this module never crashes when they are
 * missing, and tests can inject fakes.
 */
export class ComputerUseServiceFactory {
  constructor(
    private readonly platform: ComputerUsePlatform = detectPlatform(),
    private readonly overrides: {
      robot?: RobotLike;
      execAsync?: ExecAsync;
      execFileAsync?: ExecFileAsync;
      /** Inject a native addon (or null) so strategy selection is testable. */
      loadNative?: () => ComputerUseNative | null;
      resolvePid?: PidResolver;
      logger?: StrategyLogger;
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

  /**
   * Load the native addon on macOS (cached per process). Returns null on other
   * platforms or when the addon is missing/unavailable, which routes input to
   * the global robotjs strategy.
   */
  private nativeAddon(): ComputerUseNative | null {
    if (this.platform !== 'macos') return null;
    return (this.overrides.loadNative ?? loadComputerUseNative)();
  }

  /**
   * Whether targeted background actuation is available for the resolved
   * platform. macOS + addon present → `targeted-macos`, else `global`.
   */
  get inputCapability(): InputCapability {
    return this.nativeAddon() ? 'targeted-macos' : 'global';
  }

  /**
   * The loaded native addon (macOS) or null. Exposed so the tools layer can
   * capture a retained AX snapshot for `findElement`, enabling AX actuation.
   */
  getNativeAddon(): ComputerUseNative | null {
    return this.nativeAddon();
  }

  /**
   * Build the input strategy for the resolved platform. On macOS with the
   * native addon available, uses {@link TargetedMacStrategy} (background PID/AX
   * actuation) with the global robotjs strategy as its fallback. Everywhere
   * else uses the global strategy directly.
   */
  createInputStrategy(): InputStrategy {
    const global = new GlobalRobotStrategy(this.robot);
    const native = this.nativeAddon();
    if (!native) return global;
    const resolvePid = this.overrides.resolvePid ?? createPgrepPidResolver();
    return new TargetedMacStrategy(native, global, resolvePid, this.overrides.logger ?? defaultStrategyLogger);
  }

  createInputService(overlay: OverlaySink = {}): InputService {
    return new InputService(this.createInputStrategy(), overlay);
  }

  get resolvedPlatform(): ComputerUsePlatform {
    return this.platform;
  }
}
