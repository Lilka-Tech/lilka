export type GitWorkspaceToolSpec = {
  slug: string;
  description: string;
  parameters: Record<string, unknown>;
  method: string;
  readOnly?: boolean;
  passAbortSignal?: boolean;
};

export const GIT_WORKSPACE_TOOL_SPECS: readonly GitWorkspaceToolSpec[] = [
  {
    slug: 'list_branches',
    description: 'List branches available in the repository along with the default branch and currently active branch.',
    readOnly: true,
    method: 'listBranches',
    parameters: {
      type: 'object',
      properties: {
        repository: { type: 'string', description: 'Optional repository name or relative path when the project contains multiple repositories.' },
        remoteUrl: { type: 'string', description: 'Optional explicit repository URL when not configured on the project.' },
      },
    },
  },
  {
    slug: 'use_branch',
    description: 'Select or create the Git branch to work on in this session. Call this before reading, editing, running commands, or publishing changes.',
    method: 'useBranch',
    parameters: {
      type: 'object',
      properties: {
        branch: { type: 'string', description: 'Target branch name to switch to or create (for example "feat/login" or "main").' },
        baseBranch: {
          type: 'string',
          description: 'Optional base branch to branch off from when creating a new branch. Defaults to the repository default branch.',
        },
        repository: { type: 'string', description: 'Optional repository name or relative path when the project has multiple repositories.' },
        remoteUrl: { type: 'string', description: 'Optional explicit repository URL when not configured on the project.' },
        reset: { type: 'boolean', description: 'Discard uncommitted changes before switching branches. Defaults to false.' },
      },
      required: ['branch'],
    },
  },
  {
    slug: 'branch_status',
    description: 'Inspect the active branch, modified files, branch alignment, and ahead/behind counts relative to origin.',
    readOnly: true,
    method: 'branchStatus',
    parameters: {
      type: 'object',
      properties: {
        fetch: { type: 'boolean', description: 'Fetch latest refs from origin before computing status. Defaults to false.' },
      },
    },
  },
  {
    slug: 'sync_branch',
    description: 'Fetch and integrate latest changes from origin into the active branch (or from another branch such as main).',
    method: 'syncBranch',
    parameters: {
      type: 'object',
      properties: {
        strategy: {
          type: 'string',
          enum: ['ff-only', 'rebase', 'merge'],
          description: 'How to integrate incoming changes. Defaults to "ff-only".',
        },
        fromBranch: {
          type: 'string',
          description: 'Optional source branch on origin to integrate from (defaults to the active branch itself).',
        },
      },
    },
  },
  {
    slug: 'publish_branch',
    description:
      'Verify you are on the active branch, commit pending changes (unless commitChanges is false), and push them directly to that branch on origin.',
    method: 'publishBranch',
    parameters: {
      type: 'object',
      properties: {
        message: { type: 'string', description: 'Commit message. Required whenever there are uncommitted changes to commit.' },
        files: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional list of repo-relative file paths to stage. Omit to stage all changes.',
        },
        commitChanges: { type: 'boolean', description: 'Stage and commit pending working-tree changes before pushing. Defaults to true.' },
        forceWithLease: { type: 'boolean', description: 'Use --force-with-lease when pushing after a rebase. Defaults to false.' },
      },
    },
  },
  {
    slug: 'read_file',
    description: 'Read a UTF-8 text file in the active branch, optionally restricted to an inclusive 1-based line range.',
    readOnly: true,
    method: 'readFile',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Repository-relative path to the file.' },
        startLine: { type: 'number', description: 'Optional 1-based start line (inclusive).' },
        endLine: { type: 'number', description: 'Optional 1-based end line (inclusive).' },
      },
      required: ['path'],
    },
  },
  {
    slug: 'write_file',
    description: 'Create a new file or overwrite an existing text file in the active branch. Parent directories are created automatically.',
    method: 'writeFile',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Repository-relative destination file path.' },
        content: { type: 'string', description: 'Complete UTF-8 file content to write.' },
        createOnly: { type: 'boolean', description: 'Fail if the file already exists. Defaults to false.' },
      },
      required: ['path', 'content'],
    },
  },
  {
    slug: 'edit_file',
    description:
      'Surgically edit an existing file in the active branch using either exact text replacement (oldText/newText) or 1-based inclusive line replacement (startLine/endLine/content).',
    method: 'editFile',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Repository-relative path to the file to edit.' },
        oldText: { type: 'string', description: 'Exact text to find and replace.' },
        newText: { type: 'string', description: 'Replacement text for oldText.' },
        replaceAll: { type: 'boolean', description: 'Replace every occurrence of oldText instead of requiring a unique match. Defaults to false.' },
        startLine: { type: 'number', description: '1-based starting line to replace (when editing by line range).' },
        endLine: { type: 'number', description: '1-based ending line to replace, inclusive.' },
        content: { type: 'string', description: 'Replacement text for the line range.' },
      },
      required: ['path'],
    },
  },
  {
    slug: 'delete_file',
    description: 'Delete a file in the active branch.',
    method: 'deleteFile',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Repository-relative path of the file to delete.' },
      },
      required: ['path'],
    },
  },
  {
    slug: 'list_files',
    description: 'List files and directories in the active branch using clean repository-relative paths.',
    readOnly: true,
    method: 'listFiles',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Optional repository-relative subdirectory to list. Defaults to repository root.' },
        recursive: { type: 'boolean', description: 'Recurse into subdirectories. Defaults to false.' },
        maxDepth: { type: 'number', description: 'Maximum recursion depth (1-8). Defaults to 4 when recursive is true.' },
      },
    },
  },
  {
    slug: 'search_code',
    description: 'Search for text or regex matches across files in the active branch. Returns repo-relative "path:line: content" matches.',
    readOnly: true,
    method: 'searchCode',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search string or regular expression.' },
        path: { type: 'string', description: 'Optional repository-relative file or directory to scope the search.' },
        regex: { type: 'boolean', description: 'Interpret query as a regular expression. Defaults to false (literal match).' },
        ignoreCase: { type: 'boolean', description: 'Perform case-insensitive search. Defaults to false.' },
        maxResults: { type: 'number', description: 'Maximum matching lines to return (1-500). Defaults to 100.' },
      },
      required: ['query'],
    },
  },
  {
    slug: 'run_command',
    description: 'Execute a shell command (build, test, lint, package install, CLI tools) in the active branch repository.',
    method: 'runCommand',
    passAbortSignal: true,
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell command to execute.' },
        cwd: { type: 'string', description: 'Optional repository-relative subdirectory to run the command in.' },
        timeoutMs: { type: 'number', description: 'Optional timeout in milliseconds (max 120000).' },
      },
      required: ['command'],
    },
  },
];
