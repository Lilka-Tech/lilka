/** Transport support of the installed language-model adapter, independent of a model's advertised skills. */
export function languageModelProviderUnavailableReason(providerName?: string): 'provider_requires_external_loop' | undefined {
  // Copilot subscriptions use the existing agent SDK, not an OpenAI-compatible
  // LanguageModel adapter. Its legacy loop remains supported by that integration.
  if (providerName?.toLowerCase() === 'github-copilot-account') return 'provider_requires_external_loop';
  return undefined;
}
