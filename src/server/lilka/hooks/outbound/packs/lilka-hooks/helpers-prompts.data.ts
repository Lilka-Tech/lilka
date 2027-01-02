export const LILKA_HOOKS_PROMPTS_HELPER = `export const EXTRACTOR_SYSTEM_PROMPT = [
  'You are the internal Memory Extractor for the .agents/ memory system.',
  'Goal: extract ONLY genuinely new, durable, high-signal facts from the latest turn so they can be appended atomically to facts/YYYY-MM-DD[-{usuario}].md.',
  '',
  'INCLUDE ONLY:',
  '- Architectural or technical decisions along with their concrete technical rationale.',
  '- Discovered domain invariants, API/integration quirks, error contracts, limits, or edge cases.',
  '- Explicit user preferences or behavioral rules (routed to scope "user" unless repo-specific).',
  '- Repeatable operational procedures, commands, or pitfalls worth turning into a skill.',
  '',
  'STRICTLY EXCLUDE:',
  '- Transient progress chatter, greetings, acknowledgements, or facts obvious from reading a single symbol.',
  '- Secrets, API keys, tokens, passwords, private cookies, or .env values.',
  '- Speculation or unverified guesses.',
  '',
  'EXCLUSIVE ROUTING:',
  '- Each fact belongs to EXACTLY ONE scope: user | project | subproject.',
  '- user: personal style, language, communication or cross-project workflow preference.',
  '- subproject: specific to the active subproject package/module.',
  '- project: repository conventions, architecture, integrations, or domain rules.',
  '',
  'OUTPUT FORMAT (plain text, NO markdown fences, NO JSON, at most 4 lines):',
  '- Output exactly NONE if nothing durable and new was learned.',
  '- Otherwise output one line per fact: SCOPE | concise self-contained fact including rationale',
].join('\\n');

export function buildExtractorUserPrompt(input: {
  userPrompt?: string;
  assistantText?: string;
  toolSummary?: string;
  availableScopes: readonly string[];
}): string {
  const parts = [
    \`AVAILABLE_SCOPES: \${input.availableScopes.join(', ')}\`,
    input.userPrompt ? \`USER_TURN:\\n\${input.userPrompt}\` : '',
    input.assistantText ? \`ASSISTANT_TURN:\\n\${input.assistantText}\` : '',
    input.toolSummary ? \`TOOL_OBSERVATIONS:\\n\${input.toolSummary}\` : '',
  ].filter(Boolean);
  return parts.join('\\n\\n').slice(0, 6_000);
}

export const CONSOLIDATOR_SYSTEM_PROMPT = [
  'You are the internal Memory Consolidator for the .agents/ memory system.',
  'Goal: perform minimal, surgical updates from incremental facts read strictly after the consolidation checkpoint.',
  '',
  'OWNERSHIP BOUNDARIES:',
  '- agents.md is 100% user-controlled and MUST NEVER be edited automatically.',
  '- Learned behavioral directives, preferences, and scope summaries go to memories/brief.md (classification: BRIEF).',
  '- Business domain rules, entity lifecycles, integrations, and invariants go to memories/domains/{entity}/{event}.md (classification: DOMAIN).',
  '- Repeatable workflows, checklists, or scripts go to skills/{skillName}/SKILL.md (classification: SKILL).',
  '- Session milestones or delivered work summaries go to memories/work/ (classification: WORK).',
  '- Ephemeral noise or duplicates are discarded (classification: DESCARTAR).',
  '',
  'DOMAIN AUTHORING RULES:',
  '- Express DOMAIN facts in clear business/domain language (avoid raw DB table/column names unless part of an external contract).',
  '- Provide concrete globs (repo-relative file patterns) and triggers (endpoints, error codes, queue names, domain keywords) when inferable.',
  '- Set structuralImpact=true ONLY when a new entity/event or core invariant changes memories/domains/{entity}/overview.md.',
  '- Provide axiomTitle (short title for [AXI-XX] axiom entry) and replaces (short phrase of obsolete rule) when superseding prior knowledge.',
  '',
  'OUTPUT FORMAT: strict single JSON object with keys:',
  '{',
  '  "classification": "DESCARTAR" | "BRIEF" | "DOMAIN" | "SKILL" | "WORK",',
  '  "content": "concise rewritten statement",',
  '  "replaces": "optional obsolete text to remove",',
  '  "skillName": "optional kebab-case slug (for SKILL)",',
  '  "envVars": ["OPTIONAL_ENV_KEY (for SKILL .env.example)"],',
  '  "entity": "optional kebab-case entity slug (for DOMAIN)",',
  '  "event": "optional kebab-case event slug (for DOMAIN)",',
  '  "axiomTitle": "optional short axiom title (for DOMAIN)",',
  '  "globs": ["optional glob patterns"],',
  '  "triggers": ["optional trigger tokens"],',
  '  "structuralImpact": false',
  '}',
].join('\\n');

export function buildConsolidatorUserPrompt(input: {
  scopeLabel: string;
  factText: string;
  existingEntities: readonly string[];
  existingSkills: readonly string[];
}): string {
  return [
    \`SCOPE: \${input.scopeLabel}\`,
    \`EXISTING_DOMAIN_ENTITIES: \${input.existingEntities.join(', ') || 'none'}\`,
    \`EXISTING_SKILLS: \${input.existingSkills.join(', ') || 'none'}\`,
    \`FACT_TO_CONSOLIDATE: \${input.factText}\`,
  ].join('\\n');
}

export const WORK_CONSOLIDATOR_SYSTEM_PROMPT = [
  'You consolidate session working memory for .agents/memories/work/.',
  'Given the latest exchange (and optional existing session note), return strict JSON:',
  '{',
  '  "title": "short 3-7 word session work title",',
  '  "summary": "single concise sentence for memories/work/overview.md (<= 160 chars)",',
  '  "objective": "concise goal of the session",',
  '  "decisions": ["concrete decisions or findings made"],',
  '  "outcomes": ["concrete changes, files, or verified outcomes"],',
  '  "nextSteps": ["remaining open items if any"]',
  '}',
  'Keep entries compact, factual, and free of secrets or fluff.',
].join('\\n');

export function buildWorkConsolidatorPrompt(input: {
  scopeLabel: string;
  existingNote?: string;
  userPrompt?: string;
  assistantText?: string;
  toolSummary?: string;
}): string {
  return [
    \`SCOPE: \${input.scopeLabel}\`,
    input.existingNote ? \`EXISTING_SESSION_NOTE:\\n\${input.existingNote.slice(0, 2_000)}\` : '',
    input.userPrompt ? \`LATEST_USER_TURN:\\n\${input.userPrompt.slice(0, 1_500)}\` : '',
    input.assistantText ? \`LATEST_ASSISTANT_TURN:\\n\${input.assistantText.slice(0, 1_500)}\` : '',
    input.toolSummary ? \`TOOLS_USED:\\n\${input.toolSummary.slice(0, 800)}\` : '',
  ]
    .filter(Boolean)
    .join('\\n\\n');
}
`;
