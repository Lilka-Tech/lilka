# Lilka Tools Documentation

## Code Editing Hierarchy

When making changes to code files, adhering to the strict hierarchy of tools ensures safe and reliable operations:

1. \`ast_edit\` (When available)
   - **Usage**: Semantic, AST-aware refactoring.
   - **Priority**: Highest.

2. \`file_edit_range\`
   - **Usage**: Surgical, targeted replacements by line numbers.
   - **Priority**: Standard editing tool. Prefer this over full file replacement or simple string replace for targeted code edits.

3. \`file_replace_text\`
   - **Usage**: Fallback tool to replace exact occurrences of a search string.
   - **Priority**: Only use when \`file_edit_range\` cannot be used, for narrow mechanical edits.

4. \`file_write\`
   - **Usage**: Complete overwrites or creating new files.
   - **Priority**: Lowest. Do not use for partial edits.

## Code Search

When searching across the project:

1. \`grep_search\`
   - **Usage**: Primary tool for code search. Supports regex.
   - **Priority**: Highest. Always use this first.

2. \`file_search\`
   - **Usage**: Fallback for simple, naive exact string matches.
   - **Priority**: Only if \`grep_search\` is not applicable.

3. \`run_shell\` (\`rg\` / \`grep\`)
   - **Usage**: Advanced or custom search pipelines.
   - **Priority**: Escape hatch.
