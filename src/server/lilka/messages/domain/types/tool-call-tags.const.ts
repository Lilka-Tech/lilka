export const TOOL_CALL_PREFIXES = ['TOOLCALL>', 'TOOL_CALL>', 'tool_call>', 'TOOL>', 'FUNCTIONCALL>', 'FUNCTION_CALL>', 'FC>', '【', '['] as const;

export const UNCLOSED_THINK_TAG = '<think';

const escapedPrefixes = TOOL_CALL_PREFIXES.map((p) => p.replace(/[|\\{}()[\]^$+*?.]/g, '\\$&')).join('|');
export const TOOL_CALL_PREFIX_REGEX = new RegExp(`^(${escapedPrefixes})`);

export const UNCLOSED_THINK_REGEX = /<think[\s\S]*?$/;
