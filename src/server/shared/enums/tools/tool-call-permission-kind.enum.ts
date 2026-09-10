export enum ToolCallPermissionKind {
  TOOL = 'tool',
  MCP = 'mcp',
  SKILL = 'skill',
  /**
   * Grants the caller a synthetic per-advisor tool (`ask_advisor_<slug>`) bound to a single
   * advisor agent, referenced by `advisorAgentId`. Unlike other kinds it points at an
   * `AgentEntity`, not a tool/mcp/skill entity.
   */
  ADVISOR = 'advisor',
}
