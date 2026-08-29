import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { ApfelProcessManager } from '@/server/lilka/apple-intelligence/domain/services/apfel-process-manager.service';

const mockLogger = { info: mock(() => {}), warn: mock(() => {}), debug: mock(() => {}) } as any;

describe('ApfelProcessManager - start flow', () => {
  let spawnSpy: ReturnType<typeof spyOn>;
  let fetchSpy: ReturnType<typeof spyOn>;

  afterEach(() => {
    spawnSpy?.mockRestore();
    fetchSpy?.mockRestore();
  });

  it('returns false when portFinder throws', async () => {
    const mockPortFinder = { findAvailablePort: mock(() => Promise.reject(new Error('no ports'))) } as any;
    const manager = new ApfelProcessManager(mockLogger, mockPortFinder);

    const result = await manager.start();

    expect(result).toBe(false);
    expect(manager.getBaseUrl()).toBeNull();
  });

  it('returns true immediately if already running', async () => {
    const mockPortFinder = { findAvailablePort: mock(() => Promise.resolve(8085)) } as any;
    const manager = new ApfelProcessManager(mockLogger, mockPortFinder);

    // Simulate already running state by directly setting internal state
    (manager as any).running = true;

    const result = await manager.start();
    expect(result).toBe(true);
    expect(mockPortFinder.findAvailablePort).not.toHaveBeenCalled();
  });

  it('reuses a healthy apfel server instead of spawning another process', async () => {
    const mockPortFinder = {
      findRunningPort: mock(() => Promise.resolve(8087)),
      findAvailablePort: mock(() => Promise.resolve(8088)),
    } as any;
    const manager = new ApfelProcessManager(mockLogger, mockPortFinder);

    const result = await manager.start();

    expect(result).toBe(true);
    expect(manager.getBaseUrl()).toBe('http://localhost:8087/v1');
    expect(mockPortFinder.findAvailablePort).not.toHaveBeenCalled();
  });

  it('constructs correct baseUrl format from port', () => {
    const mockPortFinder = { findAvailablePort: mock(() => Promise.resolve(8083)) } as any;
    const manager = new ApfelProcessManager(mockLogger, mockPortFinder);

    // Simulate running state with a port
    (manager as any).running = true;
    (manager as any).port = 8083;

    expect(manager.getBaseUrl()).toBe('http://localhost:8083/v1');
    expect(manager.getPort()).toBe(8083);
  });

  it('stop resets all state', () => {
    const mockPortFinder = { findAvailablePort: mock(() => Promise.resolve(8080)) } as any;
    const manager = new ApfelProcessManager(mockLogger, mockPortFinder);

    // Simulate running state
    (manager as any).running = true;
    (manager as any).port = 8080;
    (manager as any).process = null;

    manager.stop();

    expect(manager.getBaseUrl()).toBeNull();
    expect(manager.getPort()).toBeNull();
    expect((manager as any).running).toBe(false);
  });

  it('stop handles process with pid gracefully', () => {
    const mockPortFinder = { findAvailablePort: mock(() => Promise.resolve(8080)) } as any;
    const manager = new ApfelProcessManager(mockLogger, mockPortFinder);

    const mockProcess = {
      pid: 12345,
      killed: false,
      kill: mock(() => {}),
    };
    (manager as any).process = mockProcess;
    (manager as any).running = true;
    (manager as any).port = 8080;

    // Mock process.kill to simulate ESRCH (process group not found)
    const killSpy = spyOn(process, 'kill').mockImplementation(() => {
      throw new Error('ESRCH');
    });

    manager.stop();

    // Should fall back to process.kill('SIGTERM')
    expect(mockProcess.kill).toHaveBeenCalledWith('SIGTERM');
    expect(manager.getBaseUrl()).toBeNull();

    killSpy.mockRestore();
  });
});
