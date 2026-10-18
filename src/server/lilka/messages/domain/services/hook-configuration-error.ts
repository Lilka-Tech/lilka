/**
 * Recognizes lower-cased error messages that originate from a lifecycle Hook's
 * action referencing a resource that is missing or out of scope (a deleted
 * agent/agency/tool/mcp/script, a dangling engine reference, or a recursion
 * guard trip).
 *
 * These must not be classified as `fallback_exhausted`: no provider was ever
 * asked to generate, so telling the user "no configured provider could complete
 * generation" hides the real cause (a broken Hook configuration) and sends them
 * to check provider/API-key settings instead of the Hook that is at fault.
 */
const HOOK_CONFIGURATION_ERROR_MARKERS = [
  'hook_action_failed',
  'hook_script_failed',
  'hook_fallback_cycle',
  'hook_execution_cancelled',
  'hook_agent_not_found',
  'hook_agency_not_found',
  'hook_agent_recursion',
  'hook_engine_reference_unavailable',
  'hook_tool_not_authorized',
  'hook_tool_unavailable',
  'hook_mcp_not_authorized',
  'hook_script_not_found',
  'hook_script_invalid_arguments',
  'hook_action_unavailable',
  'hook_transform_unavailable',
  'hook_retrieval_source_unavailable',
];

export function isHookConfigurationError(lowerCasedMessage: string): boolean {
  return HOOK_CONFIGURATION_ERROR_MARKERS.some((marker) => lowerCasedMessage.includes(marker));
}
