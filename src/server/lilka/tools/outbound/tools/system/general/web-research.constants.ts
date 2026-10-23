export const WEB_SEARCH_TOOL_NAME = 'web_search' as const;
export const WEB_FETCH_TOOL_NAME = 'web_fetch' as const;

/** Granted automatically to default workspace agents and ensured on project lilkagent. */
export const WEB_RESEARCH_AUTO_GRANT_TOOL_NAMES = [WEB_SEARCH_TOOL_NAME, WEB_FETCH_TOOL_NAME] as const;
