import type { AppRouter as ApiRouter } from "@/client/lilka/trpc/api";
import type { AppRouter as CodingAgentsRouter } from "@/client/lilka/trpc/coding-agents";
import type { AppRouter } from "@/client/lilka/trpc/server";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "./query-client";
import {
	createTRPCClient,
	createWSClient,
	wsLink,
	httpLink,
	httpSubscriptionLink,
	splitLink,
} from "@trpc/client";
import type { TRPCClient, TRPCLink } from "@trpc/client";
import { createTRPCReact } from "@trpc/react-query";
import type React from "react";
import { createContext, useState } from "react";
import { config } from "../config";

// --- Token getter for API auth (set by AuthProvider) ---
let _getAccessToken: (() => Promise<string | null>) | null = null;

const PUBLIC_API_AUTH_OPERATIONS = new Set([
	"authRouter.signInWithGoogle",
	"authRouter.refreshSession",
	"authRouter.signOut",
	"authRouter.startDesktopSignIn",
	"authRouter.exchangeDesktopSignIn",
]);

export function setApiTokenGetter(getter: () => Promise<string | null>) {
	_getAccessToken = getter;
}

// --- Local tRPC (lilka server, port 3000) ---
const localTrpcContext = createContext<any>(null);
const apiTrpcContext = createContext<any>(null);
const codingAgentsTrpcContext = createContext<any>(null);

const localTrpc = createTRPCReact<AppRouter>({ context: localTrpcContext });
export const trpc: ReturnType<typeof createTRPCReact<AppRouter>> = localTrpc;
const LocalTrpcProvider = localTrpc.Provider;

// One multiplexed connection for every local stream, shared by imperative and
// React clients. SSE connections exhaust Chromium's HTTP/1 per-origin pool and
// leave unrelated queries queued while terminals/watchers stay open.
const localSubscriptionClient = createWSClient({
	url: () => {
		const url = new URL(config.trpcUrl, window.location.href);
		url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
		return url.href;
	},
	lazy: { enabled: true, closeMs: 1_000 },
});

const createLocalLinks = (): TRPCLink<AppRouter>[] => [
	splitLink({
		condition: (op) => op.type === "subscription",
		true: wsLink({ client: localSubscriptionClient }),
		false: httpLink({ url: config.trpcUrl }),
	}),
];

export const trpcClient: TRPCClient<AppRouter> = createTRPCClient<AppRouter>({
	links: createLocalLinks(),
});

// --- API tRPC (remote API server, port 3001) ---
export const apiTrpc = createTRPCReact<ApiRouter>({ context: apiTrpcContext });
export const codingAgentsTrpc = createTRPCReact<CodingAgentsRouter>({ context: codingAgentsTrpcContext });

async function buildApiHeaders(
	opPath?: string,
): Promise<Record<string, string>> {
	if (opPath && PUBLIC_API_AUTH_OPERATIONS.has(opPath)) {
		return {};
	}
	const token = await _getAccessToken?.();
	let tenantId: string | null = null;
	try {
		tenantId = localStorage.getItem("lilka:active-tenant-id");
	} catch {
		/* server/test */
	}
	return {
		...(token ? { authorization: `Bearer ${token}` } : {}),
		...(tenantId ? { "x-lilka-tenant-id": tenantId } : {}),
	};
}

const createApiLinks = () => [
	splitLink({
		condition: (op) => op.type === "subscription",
		true: httpSubscriptionLink({
			url: config.apiUrl,
			connectionParams: async () => {
				const headers = await buildApiHeaders();
				return {
					...(headers.authorization
						? { authorization: headers.authorization }
						: {}),
					...(headers["x-lilka-tenant-id"]
						? { "x-lilka-tenant-id": headers["x-lilka-tenant-id"] }
						: {}),
				};
			},
		}),
		false: httpLink({
			url: config.apiUrl,
			async headers({ op }) {
				return buildApiHeaders(op.path);
			},
		}),
	}),
];

export const apiTrpcClient = createTRPCClient<ApiRouter>({
	links: createApiLinks(),
});

const createCodingAgentsLinks = () => [
	splitLink({
		condition: (op) => op.type === "subscription",
		true: httpSubscriptionLink({
			url: config.codingAgentsUrl,
			connectionParams: async () => {
				const headers = await buildApiHeaders();
				return {
					...(headers.authorization ? { authorization: headers.authorization } : {}),
					...(headers["x-lilka-tenant-id"] ? { "x-lilka-tenant-id": headers["x-lilka-tenant-id"] } : {}),
				};
			},
		}),
		false: httpLink({
			url: config.codingAgentsUrl,
			async headers({ op }) {
				return buildApiHeaders(op.path);
			},
		}),
	}),
];

export const codingAgentsTrpcClient = createTRPCClient<CodingAgentsRouter>({
	links: createCodingAgentsLinks(),
});

// --- Providers ---
export const TRPCProvider: React.FC<{ children: React.ReactNode }> = ({
	children,
}) => {
	const [queryClient] = useState(createQueryClient);

	const [reactTrpcClient] = useState(() =>
		localTrpc.createClient({ links: createLocalLinks() }),
	);

	const [reactApiTrpcClient] = useState(() =>
		apiTrpc.createClient({ links: createApiLinks() }),
	);
	const [reactCodingAgentsTrpcClient] = useState(() =>
		codingAgentsTrpc.createClient({ links: createCodingAgentsLinks() }),
	);

	return (
		<LocalTrpcProvider client={reactTrpcClient} queryClient={queryClient}>
			<apiTrpc.Provider client={reactApiTrpcClient} queryClient={queryClient}>
				<codingAgentsTrpc.Provider client={reactCodingAgentsTrpcClient} queryClient={queryClient}>
					<QueryClientProvider client={queryClient}>
						{children}
					</QueryClientProvider>
				</codingAgentsTrpc.Provider>
			</apiTrpc.Provider>
		</LocalTrpcProvider>
	);
};
