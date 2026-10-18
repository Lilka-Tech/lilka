import { ProviderName } from "@/server/shared/enums/ai/provider-name.enum";

/** Hide the retired auto-provisioned experiment from new configuration.
 * Do not delete persisted providers/models: historical agents may reference them.
 * User-managed OpenAI-compatible, Apfel and other local providers remain available.
 */
export function isRetiredBuiltinProvider(
	name: string | null | undefined,
): boolean {
	return name === ProviderName.APPLE_INTELLIGENCE;
}
