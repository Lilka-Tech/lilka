import { afterEach, beforeEach, expect, it, mock } from "bun:test";
import { Window } from "happy-dom";
import { act } from "react";
import type { Root } from "react-dom/client";

// A deferred promise for the active-run guard so the test can hold the network
// round-trip open and assert the optimistic bubble already rendered. Only the
// send-triggered guard call is deferred (via `deferGuard`); the hook's
// background poller and attach-active-run effect resolve immediately.
let resolveActiveGuard: ((value: unknown) => void) | null = null;
let deferGuard = false;
let startGenerationCalls = 0;

function makeQueryResult<T>(data: T) {
	return {
		data,
		isLoading: false,
		isFetching: false,
		error: null,
		refetch: async () => ({ data }),
	};
}

const invalidateNoop = async () => undefined;
const utils = {
	conversationRouter: {
		queryConversationById: {
			invalidate: invalidateNoop,
			fetch: async () => undefined,
		},
		queryConversations: { invalidate: invalidateNoop },
	},
};

mock.module(
	"@/client/lilka/features/projects/sync/ProjectSyncOrchestrator",
	() => ({
		projectSyncOrchestrator: { markDirtyAndSchedule: () => undefined },
	}),
);

mock.module("@/client/lilka/service", () => ({
	trpc: {
		useUtils: () => utils,
		conversationRouter: {
			queryConversationById: {
				// No persisted messages: the transcript is empty until the optimistic bubble lands.
				useQuery: () =>
					makeQueryResult({
						id: "conv-1",
						kind: "agent",
						targetId: "agent-1",
						projectId: null,
						messages: [],
					}),
			},
		},
	},
	trpcClient: {
		messageRouter: {
			queryActiveConversationGeneration: {
				query: () => {
					if (!deferGuard) return Promise.resolve(null);
					// Send-triggered call: never resolves until the test releases it.
					return new Promise((resolve) => {
						resolveActiveGuard = resolve;
					});
				},
			},
			queryLatestConversationGeneration: { query: async () => null },
			startConversationGeneration: {
				mutate: async () => {
					startGenerationCalls += 1;
					return { runId: "run-1", startedAt: new Date().toISOString() };
				},
			},
			subscribeConversationGeneration: {
				subscribe: () => ({ unsubscribe: () => undefined }),
			},
			queryConversationGenerationRun: { query: async () => null },
		},
	},
}));

let root: Root;
let container: HTMLDivElement;
let useConversationStream: typeof import("@/client/lilka/hooks/useConversationStream")["useConversationStream"];

beforeEach(() => {
	deferGuard = false;
	resolveActiveGuard = null;
	startGenerationCalls = 0;
	const browser = new Window();
	const requestFrame = (callback: FrameRequestCallback) =>
		setTimeout(() => callback(performance.now()), 0) as unknown as number;
	const cancelFrame = (handle: number) =>
		clearTimeout(handle as unknown as ReturnType<typeof setTimeout>);
	(
		browser as unknown as { requestAnimationFrame: typeof requestFrame }
	).requestAnimationFrame = requestFrame;
	(
		browser as unknown as { cancelAnimationFrame: typeof cancelFrame }
	).cancelAnimationFrame = cancelFrame;
	Object.assign(globalThis, {
		window: browser,
		document: browser.document,
		navigator: browser.navigator,
		Node: browser.Node,
		HTMLElement: browser.HTMLElement,
		Event: browser.Event,
		requestAnimationFrame: requestFrame,
		cancelAnimationFrame: cancelFrame,
		IS_REACT_ACT_ENVIRONMENT: true,
	});
	if (!(globalThis.crypto as { randomUUID?: () => string })?.randomUUID) {
		Object.assign(globalThis, {
			crypto: {
				...globalThis.crypto,
				randomUUID: () => `id-${Math.random().toString(16).slice(2)}`,
			},
		});
	}
	const { createRoot } = require("react-dom/client");
	({
		useConversationStream,
	} = require("@/client/lilka/hooks/useConversationStream"));
	container = document.createElement("div");
	document.body.append(container);
	root = createRoot(container);
});

afterEach(async () => {
	await act(async () => root.unmount());
	container.remove();
});

it("renders the optimistic user bubble synchronously, before the active-run network guard resolves", async () => {
	const React = require("react");
	let hookApi: ReturnType<typeof useConversationStream> | null = null;

	function Harness() {
		const api = useConversationStream({
			conversationId: "conv-1",
			agentId: "agent-1",
		});
		hookApi = api;
		return React.createElement(
			"ul",
			null,
			api.messages.map((message: any, index: number) =>
				React.createElement(
					"li",
					{ key: index, "data-role": message.role },
					textOf(message),
				),
			),
		);
	}

	await act(async () => root.render(React.createElement(Harness)));

	// No messages before send.
	expect(container.querySelectorAll("li")).toHaveLength(0);

	// Fire send but DO NOT resolve the active-run guard. The optimistic bubble
	// must appear from the synchronous setPendingUserMessage that precedes the
	// network round-trip.
	deferGuard = true;
	await act(async () => {
		void hookApi!.send("Olá mundo");
	});

	const items = [...container.querySelectorAll("li")];
	expect(items).toHaveLength(1);
	expect(items[0]?.getAttribute("data-role")).toBe("user");
	expect(items[0]?.textContent).toBe("Olá mundo");

	// Prove the bubble rendered WITHOUT the send-path guard having resolved:
	// startConversationGeneration only runs after the active-run guard settles,
	// so a bubble present while this is still 0 proves the optimistic render
	// precedes the network round-trip.
	expect(startGenerationCalls).toBe(0);

	// The hook's public `messages` also includes the pending bubble immediately,
	// independent of any query refetch.
	expect((hookApi!.messages.at(-1) as any)?.role).toBe("user");

	// Release the deferred guard so the send() promise can settle for teardown.
	await act(async () => {
		deferGuard = false;
		resolveActiveGuard?.(null);
		for (let i = 0; i < 8; i += 1) await Promise.resolve();
	});
	// The optimistic bubble is not duplicated once send proceeds.
	expect(container.querySelectorAll('li[data-role="user"]')).toHaveLength(1);
});

function textOf(message: any): string {
	if (typeof message.content === "string") return message.content;
	return message.content
		.map((part: any) => (part.type === "text" ? part.text : ""))
		.join("")
		.trim();
}
