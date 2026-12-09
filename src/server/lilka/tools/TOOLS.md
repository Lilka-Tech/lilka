# Tools module

## Execution modes

Authorized tools, skills and MCPs reach the LLM **only through discovery proxies** (`AgentCapabilityMode.DISCOVERY`, stored as `progressive`). Legacy `direct` values are normalized on write and migrated at boot.

| Proxy family | Runtime tools |
|--------------|---------------|
| Tools (incl. subagents, custom project tools and MCP tools) | `search_tools` + `execute_tool` |
| Skills | `search_skills` + `read_skill` + `execute_skill_script` |
| Code mode | `execute` |

`execute` runs model-written TypeScript in an ephemeral Bun subprocess. Inside the code, `tools.<name>(args)` dispatches to the same authorized catalog (`search_tools` and `execute_tool` are available as aliases), and only the value returned by the code reaches the model. It is exposed by name rather than through `execute_tool` because nested calls stream as preliminary results; control-flow tools (subagents, advisors, `send_task`) cannot be called from inside it.

Prompt instructions for each family are injected when the agent has permissions in that family. Synthetic advisor tools (`ask_advisor_*`) and agency runtime tools remain declaration-only exceptions outside this catalog.

## Permissions

| Capability | Source |
|------------|--------|
| Tools | `toolCallPermissions` (`kind: tool`) |
| MCPs | `toolCallPermissions` (`kind: mcp`) |
| Skills | `agent.skills` relation |

Skill access tools are not toggled in the tools catalog UI. They are derived from attached skills and exposed via the skill proxy family.

Subagents (`spawn_subagent`, `spawn_subagent_team`) are normal permitted tools executed through `execute_tool`.

## Code layout

```
outbound/tools/
├── operational/   # user-facing tools (system, lilka workspace)
└── runtime/       # discovery proxies + prompt catalog entries
```

Runtime entries:

- are not selectable in the agent tools UI
- use `persist: false` for discovery proxies
- may use `dbSource: instruction` for editable prompt catalog text

## Adding a new operational tool

1. Implement `ToolDefinition` with `execute`.
2. Register via the appropriate provider or orchestrator.
3. Assign a group (`system`, `workspace`, `skills`, etc.).
4. Ensure the tool appears in DB sync via `ToolMetadataSyncSeed`.

Do not add `execute` to runtime catalog entries. Use `executeIn: 'discovery'` for proxies or `dbSource: 'instruction'` for prompt catalog text.

## Local and managed cloud boundaries

Local tools do not infer a subscription from model arguments. `create_task` creates a local pending task (`executionVenue: local`); it does not expose platform credentials or dispatch cloud runs. Local trigger tools support the native file/cron/idle/completion contracts, without a webhook type. `set_harness_sharing` changes local portable-file consent; it does not publish a repository or grant cloud secret sharing.

Plus permits authenticated cloud execution. Pro includes Plus and adds managed secret administration/sharing and webhook triggers. Those entitlements are enforced by the platform API against the authenticated tenant and canonical plan capabilities, not renderer/tool flags. The desktop cloud task adapter uses the existing authenticated platform endpoint. `cloud_admin`, `webhook_admin` and `managed_secret_admin` expose strict operation enums through the synchronized server-held session and an enabled local-to-remote project binding. Tool identity comes from the trusted execution scope, not model-selected project/tenant/user/token fields. Cloud run creation uses a stable hashed requestKey; other remote mutations must not be retried blindly after uncertain delivery.

Ordinary local vault entries, provider credentials, MCP process environment and local scheduling remain independent of managed-cloud subscription gates. Managed secret runtime resolution uses `CloudSecretClientPort` verification and the authenticated HTTP platform transport/directory; absent, changed or unauthorized sessions fail closed. Managed creation resolves localSecretRef in the current principal/project vault, without exposing its value to the model. Webhook credentials created or rotated remotely are stored in that vault and only credentialRef is returned. Metadata and authorized reads remain available after downgrade. Personal secret sharing uses scope=user; project and user_project scopes remain distinct. Never substitute a local `plan`/`entitled` argument for an authenticated cloud verification.

Cloud worker credentials are a separate tenant-scoped namespace: `cloud_admin` listSecrets/createSecret/rotateSecret/revokeSecret uses `/v1/cloud/secrets`, while managed_secret_admin manages project/personal secrets. Create/rotate takes only localSecretRef resolved in the active principal/project vault. Revision bindings map artifact logical secret names to cloud secret metadata IDs, never project secret IDs or plaintext. Reads require authorized tenant membership/scopes; cloud secret writes require Pro and secrets:write at the API. Never blindly repeat create/rotate after an ambiguous delivery.
