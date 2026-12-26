import { describe, expect, it } from 'bun:test';
import { pruneToolOutput } from '@/server/lilka/tools/domain/services/tool-output-pruner';
import {
  DEFAULT_SEARCH_MAX_BYTES,
  GROUP_DESCRIPTIONS,
  listToolsCatalog,
  normalizeSearchText,
  parseSearchQuery,
  renderCompactTypeScriptSignature,
  type SearchableToolCandidate,
  searchToolCatalog,
  singular,
  suggestSimilarTools,
  validateSearchRegex,
} from '@/server/lilka/tools/domain/services/tool-search.engine';
import { DOTAGENTS_SCRIPT_TOOLS } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';

const SAMPLE_CATALOG: SearchableToolCandidate[] = [
  {
    name: 'file_read',
    description: 'Read a file from disk by path',
    group: 'filesystem',
    parametersSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  },
  {
    name: 'file_read_range',
    description: 'Read a specific line range from a file',
    group: 'filesystem',
    parametersSchema: { type: 'object', properties: { path: { type: 'string' }, startLine: { type: 'number' } }, required: ['path', 'startLine'] },
  },
  {
    name: 'file_write',
    description: 'Write content to a file on disk',
    group: 'filesystem',
    parametersSchema: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] },
  },
  {
    name: 'run_shell',
    description: 'Execute a command on the host machine',
    group: 'shell',
    parametersSchema: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] },
  },
  {
    name: 'grep_search',
    description: 'Search text across workspace files',
    group: 'code',
    parametersSchema: { type: 'object', properties: { pattern: { type: 'string' } }, required: ['pattern'] },
  },
  {
    name: 'create_line',
    description: 'Create a sequential or routed agency line',
    group: 'workspace',
    parametersSchema: { type: 'object', properties: { lineName: { type: 'string' } }, required: ['lineName'] },
  },
  {
    name: 'create_station',
    description: 'Add a station step to an agency line',
    group: 'workspace',
    parametersSchema: { type: 'object', properties: { stationName: { type: 'string' } }, required: ['stationName'] },
  },
  {
    name: 'notes_helper',
    description: 'Stores temporary notes about file_read behavior and bash tips',
    group: 'custom',
    tags: ['scratchpad'],
    aliases: ['quick_memo'],
    parametersSchema: { type: 'object', properties: { notebookSlug: { type: 'string' } }, required: ['notebookSlug'] },
  },
  {
    name: 'mcp__github__list_issues',
    description: 'List issues from a GitHub repository',
    group: 'mcp',
    parametersSchema: { type: 'object', properties: { owner: { type: 'string' }, repo: { type: 'string' } }, required: ['owner', 'repo'] },
  },
  {
    name: 'mcp__slack__post_message',
    description: 'Post a message into a Slack channel',
    group: 'mcp',
    parametersSchema: { type: 'object', properties: { channel: { type: 'string' }, text: { type: 'string' } }, required: ['channel', 'text'] },
  },
];

describe('tool-search.engine', () => {
  describe('normalization and singularization', () => {
    it('strips NFKD diacritics, splits camelCase and punctuation, and lowercases', () => {
      expect(normalizeSearchText('Agências de Ação!')).toBe('agencias de acao');
      expect(normalizeSearchText('qualityGate_v2')).toBe('quality gate v2');
      expect(normalizeSearchText('free-web-search')).toBe('free web search');
    });

    it('singularizes regular plurals and -ies while preserving -ss/-us/-is', () => {
      expect(singular('files')).toBe('file');
      expect(singular('agencies')).toBe('agency');
      expect(singular('status')).toBe('status');
      expect(singular('class')).toBe('class');
      expect(singular('analysis')).toBe('analysis');
    });
  });

  describe('curated metadata and specific-first ranking', () => {
    it('matches built-in curated synonyms without needing them in descriptions', () => {
      const shellOutcome = searchToolCatalog(SAMPLE_CATALOG, 'bash terminal');
      expect(shellOutcome.matchMode).toBe('specific');
      expect(shellOutcome.tools.map((t) => t.name)).toEqual(['run_shell']);

      const lineOutcome = searchToolCatalog(SAMPLE_CATALOG, 'quality_gate workflow');
      expect(lineOutcome.matchMode).toBe('specific');
      expect(lineOutcome.tools.map((t) => t.name)).toEqual(['create_line', 'create_station']);

      const realToolsOutcome = searchToolCatalog(
        [
          { name: 'file_replace_text', description: 'Replace text', group: 'filesystem', parametersSchema: { type: 'object', properties: {} } },
          { name: 'file_find', description: 'Find files', group: 'filesystem', parametersSchema: { type: 'object', properties: {} } },
        ],
        'glob',
      );
      expect(realToolsOutcome.matchMode).toBe('specific');
      expect(realToolsOutcome.tools.map((t) => t.name)).toEqual(['file_find']);
    });

    it('matches aliases and ranks exact full name / alias ahead of word-boundary prefix and prefix', () => {
      const exactName = searchToolCatalog(SAMPLE_CATALOG, 'file_read');
      expect(exactName.matchMode).toBe('specific');
      expect(exactName.tools[0].name).toBe('file_read');
      expect(exactName.tools[1].name).toBe('file_read_range');

      const aliasMatch = searchToolCatalog(SAMPLE_CATALOG, 'quick_memo');
      expect(aliasMatch.matchMode).toBe('specific');
      expect(aliasMatch.tools.map((t) => t.name)).toEqual(['notes_helper']);
    });

    it('does NOT dilute Pass 1 specific matches with description-only tools', () => {
      // notes_helper mentions "file_read" and "bash" in its description,
      // but Pass 1 matches file_read / run_shell on specific fields and must exclude notes_helper.
      const fileReadResult = searchToolCatalog(SAMPLE_CATALOG, 'file_read');
      expect(fileReadResult.matchMode).toBe('specific');
      expect(fileReadResult.tools.map((t) => t.name)).not.toContain('notes_helper');

      const bashResult = searchToolCatalog(SAMPLE_CATALOG, 'bash');
      expect(bashResult.matchMode).toBe('specific');
      expect(bashResult.tools.map((t) => t.name)).toEqual(['run_shell']);
    });

    it('falls back to Pass 2 broad AND (description + requiredArguments) ONLY when Pass 1 is empty', () => {
      const byDescription = searchToolCatalog(SAMPLE_CATALOG, 'temporary behavior');
      expect(byDescription.matchMode).toBe('broad');
      expect(byDescription.tools.map((t) => t.name)).toEqual(['notes_helper']);

      const byRequiredArg = searchToolCatalog(SAMPLE_CATALOG, 'notebookSlug');
      expect(byRequiredArg.matchMode).toBe('broad');
      expect(byRequiredArg.tools.map((t) => t.name)).toEqual(['notes_helper']);
    });

    it('falls back to Pass 3 relaxed OR ONLY when Pass 1 and Pass 2 both return empty and query has >1 term', () => {
      const relaxed = searchToolCatalog(SAMPLE_CATALOG, 'bash quantum_nonexistent');
      expect(relaxed.matchMode).toBe('relaxed');
      expect(relaxed.tools.map((t) => t.name)).toEqual(['run_shell', 'notes_helper']);
      expect(relaxed.tools[0].name).toBe('run_shell');

      const singleMiss = searchToolCatalog(SAMPLE_CATALOG, 'quantum_nonexistent');
      expect(singleMiss.tools).toEqual([]);
      expect(singleMiss.total).toBe(0);
    });

    it('filters EN and PT stop words during text search', () => {
      const en = searchToolCatalog(SAMPLE_CATALOG, 'read a file from the disk');
      expect(en.tools[0].name).toBe('file_read');

      const pt = searchToolCatalog(SAMPLE_CATALOG, 'file para read de');
      expect(pt.matchMode).toBe('specific');
      expect(pt.tools[0].name).toBe('file_read');
    });

    it('derives mcpServer from mcp__<server>__<tool> names and exposes requiredArguments', () => {
      const result = searchToolCatalog(SAMPLE_CATALOG, 'github issues');
      expect(result.matchMode).toBe('specific');
      expect(result.tools[0].name).toBe('mcp__github__list_issues');
      expect(result.tools[0].requiredArguments).toEqual(['owner', 'repo']);
    });
  });

  describe('directives and explicit group filter', () => {
    it('supports group:, pack:, tag:, name:, and mcp: inline directives', () => {
      expect(searchToolCatalog(SAMPLE_CATALOG, 'group:filesystem read').tools.map((t) => t.name)).toEqual(['file_read', 'file_read_range']);
      expect(searchToolCatalog(SAMPLE_CATALOG, 'pack:workspace line').tools.map((t) => t.name)).toEqual(['create_line', 'create_station']);
      expect(searchToolCatalog(SAMPLE_CATALOG, 'tag:scratchpad').tools.map((t) => t.name)).toEqual(['notes_helper']);
      expect(searchToolCatalog(SAMPLE_CATALOG, 'name:write').tools.map((t) => t.name)).toEqual(['file_write']);
      expect(searchToolCatalog(SAMPLE_CATALOG, 'mcp:slack').tools.map((t) => t.name)).toEqual(['mcp__slack__post_message']);
    });

    it('supports explicit options.group alongside text queries', () => {
      const outcome = searchToolCatalog(SAMPLE_CATALOG, 'read', { group: 'filesystem' });
      expect(outcome.tools.map((t) => t.name)).toEqual(['file_read', 'file_read_range']);
    });
  });

  describe('modes, wildcards, and regex safety', () => {
    it('treats bare wildcards ("", "*", ".*", ".+") as bounded deterministic list-all catalog queries', () => {
      for (const wildcard of ['', '   ', '*', '.*', '.+']) {
        const parsed = parseSearchQuery(wildcard, 'auto');
        expect(parsed.isListAll).toBe(true);

        const outcome = searchToolCatalog(SAMPLE_CATALOG, wildcard, { limit: 4 });
        expect(outcome.matchMode).toBe('catalog');
        expect(outcome.total).toBe(SAMPLE_CATALOG.length);
        expect(outcome.tools).toHaveLength(4);
        expect(outcome.hasMore).toBe(true);
      }

      const full = searchToolCatalog(SAMPLE_CATALOG, '*');
      const names = full.tools.map((t) => t.name);
      // Native tools appear before MCP tools, alphabetically within each bucket
      expect(names.slice(-2)).toEqual(['mcp__github__list_issues', 'mcp__slack__post_message']);
    });

    it('auto-detects regex metacharacters and prioritizes specific matches over broad description matches', () => {
      const regexOutcome = searchToolCatalog(SAMPLE_CATALOG, '^file_(read|write)$');
      expect(regexOutcome.matchMode).toBe('regex');
      expect(regexOutcome.tools.map((t) => t.name)).toEqual(['file_read', 'file_write']);

      const descOnlyRegex = searchToolCatalog(SAMPLE_CATALOG, 'temporary\\s+notes', { mode: 'regex' });
      expect(descOnlyRegex.matchMode).toBe('regex');
      expect(descOnlyRegex.tools.map((t) => t.name)).toEqual(['notes_helper']);
    });

    it('rejects overly long or catastrophic-backtracking regex patterns safely', () => {
      expect(validateSearchRegex('a'.repeat(129)).code).toBe('SEARCH_QUERY_TOO_COMPLEX');
      expect(validateSearchRegex('(a+)+$').code).toBe('SEARCH_QUERY_TOO_COMPLEX');
      expect(validateSearchRegex('(a{1,5})+').code).toBe('SEARCH_QUERY_TOO_COMPLEX');
      expect(validateSearchRegex('[a-z]++').code).toBe('SEARCH_QUERY_TOO_COMPLEX');

      const unsafeAuto = searchToolCatalog(SAMPLE_CATALOG, '(a+)+');
      expect(unsafeAuto.matchMode).toBe('invalid_regex');
      expect(unsafeAuto.tools).toEqual([]);
      expect(unsafeAuto.error).toBeDefined();

      const badExplicitRegex = searchToolCatalog(SAMPLE_CATALOG, '[unclosed', { mode: 'regex' });
      expect(badExplicitRegex.matchMode).toBe('invalid_regex');
      expect(badExplicitRegex.error).toBeDefined();
    });

    it('defaults to typescript format for search and group listing while honoring explicit summary and json_schema formats', () => {
      const defaultSearch = searchToolCatalog(SAMPLE_CATALOG, 'file_read');
      expect(defaultSearch.tools[0].parameters).toBeUndefined();
      expect(defaultSearch.tools[0].signature).toContain('file_read(args: { path: string }): Promise<unknown>');

      const defaultGroup = listToolsCatalog(SAMPLE_CATALOG, { group: 'filesystem' });
      expect(defaultGroup.matchMode).toBe('catalog');
      if (defaultGroup.matchMode !== 'groups') {
        expect(defaultGroup.tools[0].signature).toContain('Promise<unknown>');
        expect(defaultGroup.tools[0].parameters).toBeUndefined();
      }

      const explicitSummary = searchToolCatalog(SAMPLE_CATALOG, 'file_read', { format: 'summary' });
      expect(explicitSummary.tools[0].signature).toBeUndefined();
      expect(explicitSummary.tools[0].parameters).toBeUndefined();

      const withSchema = searchToolCatalog(SAMPLE_CATALOG, 'file_read', { includeSchema: true, limit: 1 });
      expect(withSchema.tools).toHaveLength(1);
      expect(withSchema.hasMore).toBe(true);
      expect(withSchema.tools[0].parameters).toHaveProperty('properties');
      expect(withSchema.tools[0].signature).toBeUndefined();

      expect(renderCompactTypeScriptSignature('file_read_range', SAMPLE_CATALOG[1].parametersSchema)).toBe(
        'file_read_range(args: { path: string; startLine: number }): Promise<unknown>',
      );
    });
  });

  describe('suggestSimilarTools', () => {
    it('suggests top similar permitted tools for partial and misspelled names', () => {
      expect(suggestSimilarTools(SAMPLE_CATALOG, 'file_raed', 5)).toContain('file_read');
      expect(suggestSimilarTools(SAMPLE_CATALOG, 'run_shel', 5)[0]).toBe('run_shell');
      expect(suggestSimilarTools(SAMPLE_CATALOG, 'create_workflow_line', 5)).toContain('create_line');
      expect(suggestSimilarTools(SAMPLE_CATALOG, 'zzzz_qqqq_9999', 5)).toEqual([]);
    });
  });

  describe('Phase 2: pagination, byte budgeting, TypeScript format, batch names, groups, and engineering priority', () => {
    const fullSeedCatalog: SearchableToolCandidate[] = DOTAGENTS_SCRIPT_TOOLS.map((seed) => ({
      name: seed.slug,
      description: String(seed.definition.description ?? seed.slug),
      group: String(seed.definition.pack ?? seed.packSlug),
      tags: Array.isArray(seed.definition.tags) ? (seed.definition.tags as string[]) : undefined,
      parametersSchema: (seed.definition.parameters as SearchableToolCandidate['parametersSchema']) ?? { type: 'object', properties: {} },
    }));

    it('paginates a 230+ tool catalog with includeSchema=true cleanly without mid-JSON truncation or loss', () => {
      expect(fullSeedCatalog.length).toBeGreaterThanOrEqual(230);

      const firstPage = searchToolCatalog(fullSeedCatalog, '*', { includeSchema: true, limit: 100 });
      expect(firstPage.matchMode).toBe('catalog');
      expect(firstPage.offset).toBe(0);
      expect(firstPage.total).toBe(fullSeedCatalog.length);
      expect(firstPage.hasMore).toBe(true);
      expect(firstPage.nextOffset).toBe(firstPage.tools.length);
      expect(firstPage.groups).toBeDefined();
      const groupSum = Object.values(firstPage.groups ?? {}).reduce((acc, n) => acc + n, 0);
      expect(groupSum).toBe(fullSeedCatalog.length);

      // Must fit strictly inside DEFAULT_SEARCH_MAX_BYTES and never be pruned into truncated envelope
      const serializedFirst = JSON.stringify(firstPage);
      expect(() => JSON.parse(serializedFirst)).not.toThrow();
      expect(Buffer.byteLength(serializedFirst, 'utf8')).toBeLessThanOrEqual(DEFAULT_SEARCH_MAX_BYTES);
      expect(pruneToolOutput(firstPage)).toBe(firstPage);

      // Paginate through 100% of the catalog via offset/nextOffset
      const seenNames: string[] = [];
      let offset: number | undefined = 0;
      let pages = 0;
      while (offset !== undefined) {
        const page = searchToolCatalog(fullSeedCatalog, '*', { includeSchema: true, limit: 100, offset });
        pages += 1;
        expect(pages).toBeLessThan(100);
        expect(page.tools.length).toBeGreaterThan(0);
        expect(Buffer.byteLength(JSON.stringify(page), 'utf8')).toBeLessThanOrEqual(DEFAULT_SEARCH_MAX_BYTES);
        expect(pruneToolOutput(page)).toBe(page);
        for (const tool of page.tools) seenNames.push(tool.name);
        if (page.hasMore) {
          expect(page.nextOffset).toBe(offset + page.tools.length);
          offset = page.nextOffset;
        } else {
          expect(page.nextOffset).toBeUndefined();
          offset = undefined;
        }
      }

      expect(seenNames).toHaveLength(fullSeedCatalog.length);
      expect(new Set(seenNames).size).toBe(fullSeedCatalog.length);
      expect(seenNames).toContain('list_lines');
      expect(seenNames).toContain('create_line');
      expect(seenNames).toContain('create_task');
      expect(seenNames).toContain('file_read');
      expect(seenNames).toContain('run_shell');
    });

    it('ranks core harness-control and workspace Line tools on page 1 and ahead of add_knowledge_source and create_hook on "*"', () => {
      const existingNames = new Set(fullSeedCatalog.map((tool) => tool.name));
      const catalogWithNewTools: SearchableToolCandidate[] = [
        ...fullSeedCatalog,
        ...(!existingNames.has('create_line_workflow')
          ? [
              {
                name: 'create_line_workflow',
                description: 'Create a complete Line workflow with stations and agents in one call',
                group: 'harness-control',
                parametersSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
              },
            ]
          : []),
        ...(!existingNames.has('list_assignable_tools')
          ? [
              {
                name: 'list_assignable_tools',
                description: 'List assignable tools for agent configuration',
                group: 'harness-control',
                parametersSchema: { type: 'object', properties: {} },
              },
            ]
          : []),
      ];
      const page1 = searchToolCatalog(catalogWithNewTools, '*', { limit: 20 });
      const page1Names = page1.tools.map((t) => t.name);
      for (const expectedOnPage1 of ['list_lines', 'create_line', 'create_line_workflow', 'list_agents', 'create_agent', 'create_task', 'file_read']) {
        expect(page1Names).toContain(expectedOnPage1);
      }

      const allOrdered: string[] = [];
      let offset: number | undefined = 0;
      while (offset !== undefined) {
        const page = searchToolCatalog(catalogWithNewTools, '*', { limit: 100, offset });
        allOrdered.push(...page.tools.map((t) => t.name));
        offset = page.hasMore ? page.nextOffset : undefined;
      }

      const idx = (name: string) => allOrdered.indexOf(name);
      for (const core of ['list_lines', 'create_line', 'create_line_workflow', 'create_task', 'file_read']) {
        expect(idx(core)).toBeGreaterThanOrEqual(0);
        expect(idx(core)).toBeLessThan(idx('add_knowledge_source'));
        expect(idx(core)).toBeLessThan(idx('create_hook'));
      }
      expect(idx('list_lines')).toBeLessThan(idx('create_task'));
      expect(idx('create_task')).toBeLessThan(idx('file_read'));
    });

    it('ranks name matches above tool tags above group tags so search_tools("line") puts all Line tools at the top', () => {
      const existingNames = new Set(fullSeedCatalog.map((tool) => tool.name));
      const catalogWithLineWorkflow: SearchableToolCandidate[] = existingNames.has('create_line_workflow')
        ? fullSeedCatalog
        : [
            ...fullSeedCatalog,
            {
              name: 'create_line_workflow',
              description: 'Bootstrap a complete Line workflow with stations and agents',
              group: 'harness-control',
              parametersSchema: { type: 'object', properties: {} },
            },
          ];

      const outcome = searchToolCatalog(catalogWithLineWorkflow, 'line', { limit: 20 });
      expect(outcome.matchMode).toBe('specific');
      const topNames = outcome.tools.slice(0, 12).map((t) => t.name);
      for (const lineTool of [
        'list_lines',
        'get_line',
        'create_line',
        'create_line_workflow',
        'update_line',
        'delete_line',
        'list_tasks_by_line',
        'set_station_sub_line',
      ]) {
        expect(topNames).toContain(lineTool);
      }
      const allMatched = outcome.tools.map((t) => t.name);
      expect(allMatched).not.toContain('cancel_trigger');
      expect(allMatched).not.toContain('connect_mcp');

      // Explicit tier check: name match (800) > tool tag match (400) > group tag match (180)
      const tierCandidates: SearchableToolCandidate[] = [
        { name: 'alpha_group_only', description: 'Generic tool', group: 'harness-control', parametersSchema: { type: 'object', properties: {} } },
        {
          name: 'beta_tool_tag',
          description: 'Generic tool',
          group: 'custom',
          tags: ['orchestration'],
          parametersSchema: { type: 'object', properties: {} },
        },
        {
          name: 'zeta_orchestration_tool',
          description: 'Generic tool',
          group: 'custom',
          parametersSchema: { type: 'object', properties: {} },
        },
      ];
      const ranked = searchToolCatalog(tierCandidates, 'orchestration');
      expect(ranked.tools.map((t) => t.name)).toEqual(['zeta_orchestration_tool', 'beta_tool_tag', 'alpha_group_only']);
    });

    it('lists permitted groups sorted by priority with descriptions, query filtering, and byte budgeting in listToolsCatalog', () => {
      for (const requiredGroup of [
        'harness-control',
        'workspace',
        'filesystem',
        'code',
        'shell',
        'git',
        'lsp',
        'skills',
        'ai',
        'system',
        'work_browser',
        'office',
        'mcp',
        'decisions',
        'semantic',
        'media-image',
        'media-audio',
        'media-video',
        'user_hooks',
        'git_workspace',
      ]) {
        expect(GROUP_DESCRIPTIONS.get(requiredGroup)?.length).toBeGreaterThan(10);
      }

      const listed = listToolsCatalog(fullSeedCatalog);
      expect(listed.matchMode).toBe('groups');
      if (listed.matchMode !== 'groups') return;
      expect(listed.totalTools).toBe(fullSeedCatalog.length);
      expect(listed.totalGroups).toBeGreaterThan(10);
      expect(listed.offset).toBe(0);
      expect(listed.groups.slice(0, 6).map((g) => g.group)).toEqual(['harness-control', 'workspace', 'filesystem', 'code', 'shell', 'git']);
      expect(listed.groups[0].description).toBe(GROUP_DESCRIPTIONS.get('harness-control')!);
      expect(listed.groups[0].toolCount).toBe(listed.groups[0].tools.length);
      expect(Buffer.byteLength(JSON.stringify(listed), 'utf8')).toBeLessThanOrEqual(DEFAULT_SEARCH_MAX_BYTES);

      // Query without group filters groups by slug, description, group tags, or member tools
      const bySlug = listToolsCatalog(fullSeedCatalog, { query: 'browser' });
      expect(bySlug.matchMode).toBe('groups');
      if (bySlug.matchMode === 'groups') {
        expect(bySlug.groups[0].group).toBe('work_browser');
      }

      const byMemberTool = listToolsCatalog(fullSeedCatalog, { query: 'spreadsheet' });
      expect(byMemberTool.matchMode).toBe('groups');
      if (byMemberTool.matchMode === 'groups') {
        expect(byMemberTool.groups[0].group).toBe('office');
      }

      // Tight byte budget paginates cleanly with zero mid-JSON truncation
      const budgeted = listToolsCatalog(fullSeedCatalog, { limit: 100, maxBytes: 1_500 });
      expect(budgeted.matchMode).toBe('groups');
      if (budgeted.matchMode === 'groups') {
        expect(budgeted.groups.length).toBeGreaterThan(0);
        expect(budgeted.hasMore).toBe(true);
        expect(budgeted.nextOffset).toBe(budgeted.groups.length);
        expect(Buffer.byteLength(JSON.stringify(budgeted), 'utf8')).toBeLessThanOrEqual(1_500);
      }
    });

    it('lists tools within a specific group with exact group isolation, query filtering, format options, and unknown-group errors', () => {
      const gitOnly = listToolsCatalog(fullSeedCatalog, { group: 'git', limit: 50, format: 'typescript' });
      expect(gitOnly.matchMode).toBe('catalog');
      if (gitOnly.matchMode === 'groups') return;
      expect(gitOnly.group).toBe('git');
      expect(gitOnly.tools.length).toBeGreaterThan(0);
      expect(gitOnly.tools.every((tool) => tool.group === 'git')).toBe(true);
      expect(gitOnly.tools[0].signature).toContain('Promise<unknown>');
      expect(Buffer.byteLength(JSON.stringify(gitOnly), 'utf8')).toBeLessThanOrEqual(DEFAULT_SEARCH_MAX_BYTES);

      const filtered = listToolsCatalog(fullSeedCatalog, { group: 'git', query: 'branch', includeSchema: true });
      expect(filtered.matchMode).toBe('specific');
      if (filtered.matchMode === 'groups') return;
      expect(filtered.group).toBe('git');
      expect(filtered.tools.map((t) => t.name)).toContain('git_branch_list');
      expect(filtered.tools[0].parameters).toHaveProperty('properties');

      const missing = listToolsCatalog(fullSeedCatalog, { group: 'nonexistent_pack_xyz' });
      if (missing.matchMode === 'groups') return;
      expect(missing.tools).toEqual([]);
      expect(missing.total).toBe(0);
      expect(missing.error).toContain('nonexistent_pack_xyz');
      expect(missing.error).toContain('Available groups:');
    });

    it('supports batch exact lookup via names preserving caller order and supporting format options', () => {
      const result = searchToolCatalog(fullSeedCatalog, '', {
        names: ['create_task', 'file_read', 'nonexistent_xyz', 'create_line', 'file_read'],
        format: 'typescript',
      });

      expect(result.matchMode).toBe('names');
      expect(result.total).toBe(3);
      expect(result.offset).toBe(0);
      expect(result.hasMore).toBe(false);
      expect(result.nextOffset).toBeUndefined();
      expect(result.tools.map((t) => t.name)).toEqual(['create_task', 'file_read', 'create_line']);
      for (const tool of result.tools) {
        expect(tool.parameters).toBeUndefined();
        expect(tool.signature).toBeDefined();
        expect(tool.signature).toContain(`/** `);
        expect(tool.signature).toContain(`${tool.name}(`);
        expect(tool.signature).toContain('): Promise<unknown>');
      }
      expect(result.tools[0].signature).toContain('input: string');
      expect(result.tools[0].signature).toContain('lineId?: string');
    });

    it('renders compact TypeScript signatures significantly smaller than JSON schemas', () => {
      const tsOutcome = searchToolCatalog(fullSeedCatalog, 'group:harness-control', { format: 'typescript', limit: 50 });
      const jsonOutcome = searchToolCatalog(fullSeedCatalog, 'group:harness-control', { format: 'json_schema', limit: 50 });

      expect(tsOutcome.tools.length).toBeGreaterThan(0);
      expect(tsOutcome.tools[0].signature).toContain('Promise<unknown>');
      expect(tsOutcome.tools[0].parameters).toBeUndefined();
      expect(jsonOutcome.tools[0].parameters).toBeDefined();
      expect(jsonOutcome.tools[0].signature).toBeUndefined();

      const tsPerTool = Buffer.byteLength(JSON.stringify(tsOutcome.tools), 'utf8') / tsOutcome.tools.length;
      const jsonPerTool = Buffer.byteLength(JSON.stringify(jsonOutcome.tools), 'utf8') / jsonOutcome.tools.length;
      expect(tsPerTool).toBeLessThan(jsonPerTool);
    });

    it('always returns at least 1 tool even when a single schema exceeds maxBytes', () => {
      const giantTool: SearchableToolCandidate = {
        name: 'giant_tool',
        description: 'A tool with a huge schema',
        group: 'custom',
        parametersSchema: {
          type: 'object',
          properties: Object.fromEntries(
            Array.from({ length: 60 }, (_, i) => [
              `field_${i}`,
              {
                type: 'object',
                description: `Detailed description ${'x'.repeat(180)}`,
                properties: { nested: { type: 'string', description: 'y'.repeat(180) } },
              },
            ]),
          ),
          required: ['field_0'],
        },
      };

      const first = searchToolCatalog([giantTool, SAMPLE_CATALOG[0]], '*', { includeSchema: true, maxBytes: 4_000 });
      expect(first.tools).toHaveLength(1);
      expect(first.tools[0].name).toBe('file_read');
      expect(first.hasMore).toBe(true);
      expect(first.nextOffset).toBe(1);

      const second = searchToolCatalog([giantTool, SAMPLE_CATALOG[0]], '*', { includeSchema: true, maxBytes: 4_000, offset: 1 });
      expect(second.tools).toHaveLength(1);
      expect(second.tools[0].name).toBe('giant_tool');
      expect(second.hasMore).toBe(false);
      expect(second.nextOffset).toBeUndefined();
      expect(second.tools[0].parameters?.properties).toBeDefined();
      expect(Buffer.byteLength(JSON.stringify(second), 'utf8')).toBeLessThan(Buffer.byteLength(JSON.stringify(giantTool.parametersSchema), 'utf8'));
    });

    it('compacts verbose Zod boilerplate from discovered JSON schemas without mutating inputs', () => {
      const original: SearchableToolCandidate = {
        name: 'strict_uuid_tool',
        description: 'Accepts uuid and integer',
        group: 'workspace',
        parametersSchema: {
          $schema: 'https://json-schema.org/draft/2020-12/schema',
          title: 'StrictUuidInput',
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid', pattern: '^[0-9a-f-]{36}$' },
            count: { type: 'integer', minimum: -9007199254740991, maximum: 9007199254740991 },
          },
          required: [],
          additionalProperties: true,
        },
      };

      const outcome = searchToolCatalog([original], 'strict_uuid_tool', { format: 'json_schema' });
      const params = outcome.tools[0].parameters as Record<string, any>;
      expect(params.$schema).toBeUndefined();
      expect(params.title).toBeUndefined();
      expect(params.required).toBeUndefined();
      expect(params.additionalProperties).toBeUndefined();
      expect(params.properties.id.pattern).toBeUndefined();
      expect(params.properties.count.minimum).toBeUndefined();
      expect(params.properties.count.maximum).toBeUndefined();
      // Original candidate schema stays untouched
      expect((original.parametersSchema as Record<string, any>).$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    });

    it('supports updated curated tags for lines, stations, git_branch_*, and code tools', () => {
      const res = searchToolCatalog(fullSeedCatalog, 'branch checkout');
      expect(res.matchMode).toBe('specific');
      expect(res.tools.map((t) => t.name)).toContain('git_branch_checkout');

      const createTaskRes = searchToolCatalog(fullSeedCatalog, 'execute line workflow');
      expect(createTaskRes.tools.map((t) => t.name)).toContain('create_task');

      const stationRes = searchToolCatalog(fullSeedCatalog, 'list stations');
      expect(stationRes.tools.map((t) => t.name)).toContain('list_stations');
    });
  });
});
