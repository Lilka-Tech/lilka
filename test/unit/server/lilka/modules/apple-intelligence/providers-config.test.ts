import { expect, it } from "bun:test";
import { ALL_PROVIDER_CONFIGS } from "@/server/lilka/providers/outbound/seed/providers.config";
import { ProviderName } from "@/server/shared/enums/ai/provider-name.enum";

it("does not seed the retired Apple Intelligence integration", () => {
	expect(ALL_PROVIDER_CONFIGS.map((provider) => provider.name)).not.toContain(
		ProviderName.APPLE_INTELLIGENCE,
	);
});
