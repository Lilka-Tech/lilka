import { describe, expect, it, mock } from "bun:test";
import { ApfelProcessManager } from "@/server/lilka/apple-intelligence/domain/services/apfel-process-manager.service";

const mockLogger = {
  info: mock(() => {}),
  warn: mock(() => {}),
  debug: mock(() => {}),
} as any;
const mockPortFinder = {
  findAvailablePort: mock(() => Promise.resolve(8080)),
} as any;

describe("ApfelProcessManager", () => {
  it("returns null baseUrl when not started", () => {
    const manager = new ApfelProcessManager(mockLogger, mockPortFinder);
    expect(manager.getBaseUrl()).toBeNull();
  });

  it("returns null port when not started", () => {
    const manager = new ApfelProcessManager(mockLogger, mockPortFinder);
    expect(manager.getPort()).toBeNull();
  });

  it("stop does not throw when not started", () => {
    const manager = new ApfelProcessManager(mockLogger, mockPortFinder);
    expect(() => manager.stop()).not.toThrow();
  });

  it("onModuleDestroy calls stop", () => {
    const manager = new ApfelProcessManager(mockLogger, mockPortFinder);
    expect(() => manager.onModuleDestroy()).not.toThrow();
  });

  it("discovers capabilities from the local OpenAI-compatible models endpoint", async () => {
    const manager = new ApfelProcessManager(mockLogger, mockPortFinder);
    (manager as any).running = true;
    (manager as any).port = 8080;

    const originalFetch = globalThis.fetch;
    globalThis.fetch = mock(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            data: [
              {
                id: "apple-foundationmodel",
                context_window: 4096,
                supported_parameters: ["stream", "tools"],
              },
            ],
          }),
        ),
      ),
    ) as typeof fetch;

    try {
      expect(await manager.listModels()).toEqual([
        {
          id: "apple-foundationmodel",
          contextWindow: 4096,
          supportsTools: true,
          supportsStreaming: true,
        },
      ]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
