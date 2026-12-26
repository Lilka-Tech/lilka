import type { ToolParametersSchema } from '../../../domain/types/tool.types';

export const LIST_TOOLS_SCHEMA: ToolParametersSchema = {
  type: 'object',
  properties: {
    group: {
      type: 'string',
      description:
        'Optional tool group slug (e.g. "harness-control", "workspace", "filesystem", "code", "shell", "git", "mcp"). Omit to browse all permitted tool groups with counts and tool names; specify a group to list tools inside it.',
    },
    query: {
      type: 'string',
      description:
        'Optional keyword filter. When group is omitted, filters groups matching across group slug, description, group tags, or member tool names/tags/descriptions. When group is specified, filters tools inside that group.',
    },
    limit: {
      type: 'integer',
      minimum: 1,
      maximum: 100,
      description: 'Maximum number of groups or tools to return per page (default: 20, max: 100).',
    },
    offset: {
      type: 'integer',
      minimum: 0,
      description: 'Zero-based pagination offset. Pass nextOffset from the previous response when hasMore is true to read subsequent pages.',
    },
    format: {
      type: 'string',
      enum: ['summary', 'typescript', 'json_schema'],
      description:
        'Output detail format when group is specified: "typescript" (default) returns compact TypeScript call signatures with JSDoc, "summary" omits parameter schemas, and "json_schema" returns compacted JSON parameter schemas. Defaults to "json_schema" when include_schema is true, otherwise "typescript".',
    },
    include_schema: {
      type: 'boolean',
      description: 'Backwards-compatible shorthand for format="json_schema" when group is specified.',
    },
  },
};

export const SEARCH_TOOLS_SCHEMA: ToolParametersSchema = {
  type: 'object',
  properties: {
    query: {
      type: 'string',
      description:
        'Search query by name, tags, group, or description. Supports inline directives (group:<name>, pack:<name>, tag:<tag>, name:<pattern>, mcp:<server>), regex patterns, or "*" / "" to list all permitted tools. Optional when names is provided.',
    },
    mode: {
      type: 'string',
      enum: ['auto', 'text', 'regex'],
      description:
        'Search mode. "auto" (default) auto-detects regex metacharacters (except bare "*", ".*", ".+" which list all tools), "text" forces normalized keyword search, and "regex" forces regex search.',
    },
    group: {
      type: 'string',
      description: 'Optional tool group/pack filter (equivalent to inline group:<name>).',
    },
    limit: {
      type: 'integer',
      minimum: 1,
      maximum: 100,
      description: 'Maximum number of tools to return per page (default: 20, max: 100).',
    },
    offset: {
      type: 'integer',
      minimum: 0,
      description: 'Zero-based pagination offset. Pass nextOffset from the previous response when hasMore is true to read subsequent pages.',
    },
    names: {
      type: 'array',
      items: { type: 'string' },
      description: 'Exact batch lookup of multiple permitted tool names in a single call (e.g. ["file_read", "run_shell", "create_task"]).',
    },
    format: {
      type: 'string',
      enum: ['summary', 'typescript', 'json_schema'],
      description:
        'Output detail format: "typescript" (default) returns compact TypeScript call signatures with JSDoc, "summary" omits parameter schemas, and "json_schema" returns compacted JSON parameter schemas. Defaults to "json_schema" when include_schema is true, otherwise "typescript".',
    },
    include_schema: {
      type: 'boolean',
      description:
        'Backwards-compatible shorthand for format="json_schema". When true (and format is omitted), includes compacted parameter schemas for each tool.',
    },
  },
};

export const EXECUTE_TOOLS_SCHEMA: ToolParametersSchema = {
  type: 'object',
  properties: {
    code_mode: {
      type: 'boolean',
      description:
        'When true, runs multi-tool orchestration via `code` using `await tools.<name>(args)` and `Promise.all([...])`. When omitted or false, executes a single tool via `name` and `args`.',
    },
    name: {
      type: 'string',
      description:
        'Exact name of the target tool to execute in single-tool mode (required when code_mode is omitted or false), as returned by list_tools or search_tools. Never pass "execute_tools" as name; pass the target tool name directly (e.g. "create_task", "file_read").',
    },
    args: {
      type: 'object',
      description:
        'Arguments to pass to the tool in single-tool mode. Use list_tools({ group }) or search_tools(...) (which return TypeScript signatures by default) to inspect exact parameters.',
      additionalProperties: true,
    },
    code: {
      type: 'string',
      description:
        'Async JavaScript snippet (required when code_mode is true) ONLY for chaining or parallelizing authorized tool calls via `await tools.<name>(args)` and returning a compact summary. Do not use imports, TypeScript scripts, or direct filesystem I/O.',
    },
    timeoutMs: {
      type: 'integer',
      minimum: 1000,
      maximum: 3_600_000,
      description: 'Optional timeout in milliseconds for code_mode execution (default: 600000, max: 3600000).',
    },
  },
};

export const EXECUTE_TOOL_SCHEMA: ToolParametersSchema = EXECUTE_TOOLS_SCHEMA;
