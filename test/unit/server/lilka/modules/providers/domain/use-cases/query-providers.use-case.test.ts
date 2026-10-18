import { describe, expect, it } from "bun:test";
import { QueryProvidersUseCase } from "@/server/lilka/providers/domain/use-cases/query-providers.use-case";

describe("QueryProvidersUseCase", () => {
	it("returns all providers from the repository", async () => {
		const providers = [
			{ id: "p-2", name: "Beta" },
			{ id: "p-1", name: "Alpha" },
		];
		const loggerMock = {
			setContext: () => {},
			info: () => {},
			debug: () => {},
		};
		const repoMock = { findAll: async () => providers };

		const useCase = new QueryProvidersUseCase(
			loggerMock as any,
			repoMock as any,
		);
		const result = await useCase.execute();

		expect(result).toEqual([
			{ id: "p-1", name: "Alpha" },
			{ id: "p-2", name: "Beta" },
		] as any);
	});
});

it("hides retired builtin Apple rows without deleting local provider data", async () => {
	const providers = [
		{ id: "apple", name: "apple-intelligence" },
		{ id: "custom", name: "My Apfel" },
		{ id: "openai", name: "openai" },
	];
	const useCase = new QueryProvidersUseCase(
		{ debug() {} } as any,
		{ findAll: async () => providers } as any,
	);
	expect((await useCase.execute()).map((provider) => provider.id)).toEqual([
		"custom",
		"openai",
	]);
	expect(providers).toHaveLength(3);
});
