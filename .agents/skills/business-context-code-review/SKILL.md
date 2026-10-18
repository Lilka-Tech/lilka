---
name: business-context-code-review
description: "Review pull requests, diffs, commits, branches, patches, or code with business context as the primary lens. Use whenever the user asks to review code, a PR, or an implementation, especially when the change is linked to a ticket, epic, initiative, specification, documentation, prior discussion, or operational workflow. Investigate those sources before judging the code, then include concrete correctness, security, performance, maintainability, design, and test findings without turning the review into a style audit."
---

## Uso no Lilka

Escopo: Lilka. Origem: `/Users/caleul/.codex/skills/business-context-code-review`. Importação em 18/10/2026.

Este pacote preserva procedimentos e recursos da origem; ele não autoriza executar scripts, publicar textos, criar automações ou alterar serviços. Use o Access Broker para serviços externos e mantenha a aprovação do usuário antes de publicar mensagens/comentários. Não copie credenciais.

Nomes de ferramentas de Codex/Cursor/Kiro no texto original não significam que existam aqui. Descubra as ferramentas Lilka; use Lilka Workspace Manager para configurar skills/agentes, ferramentas locais para arquivos e spawn_subagent_team para delegação. Não chame APIs de uma plataforma ausente como se fossem nativas do Lilka.

Dependências/adaptações: [{"original": "access-broker MCP", "status": "requires-verification"}, {"original": "Codex app tools/runtime", "status": "requires-verification"}, {"original": "access-broker MCP", "mappedLilkaTool": "Existing project-scoped Access Broker MCP; discover list_integrations/list_tools/call_tool contracts", "status": "reuse-existing-no-extra-connector"}].

# Business-context code review

Perform a read-only review that answers the central question: does this change implement the intended business initiative correctly, completely, and safely within the existing system?

Treat business behavior as the primary review axis. Use technical principles to explain concrete consequences, not as a checklist detached from the initiative.

## Preserve the review boundary

- Do not modify code, create commits, push branches, update tickets, approve a PR, or post comments while reviewing.
- If the user later asks to post comments, show the exact proposed text and obtain confirmation immediately before posting.
- Do not delegate unless the user or applicable instructions explicitly request delegation.
- Read and follow every applicable `AGENTS.md` and project review guide before inspecting the change.

## Establish the actual change

For a PR, collect its metadata, description, source and destination branches, commits, complete merge diff, existing discussion, build state, and linked work items. Prefer the repository provider's PR diff because it represents what would merge. If reviewing locally, resolve the merge base and inspect the complete diff plus enough surrounding code, tests, configuration, schemas, and call sites to understand every changed path.

For a non-PR review, establish the exact target: uncommitted diff, branch, commit range, patch, files, or pasted code. Apply the same investigation wherever linked context exists.

Use `mcp-first-operations` when the review requires Jira, Confluence, Bitbucket, GitHub, CI, logs, or another corporate service. Use the Access Broker exclusively; if it fails, follow that skill's repair workflow rather than switching to a direct service route.

## Reconstruct the business initiative

Start from identifiers and links in the PR title, description, branch, commits, and discussion. Build a compact evidence map before reaching conclusions:

1. Read the directly linked card completely: problem, expected behavior, acceptance criteria, comments, attachments, status, dependencies, and later corrections.
2. Follow its parent epic or initiative. Read the epic's objective, scope, sequencing, rollout plan, and success conditions.
3. Inspect related cards when they can change the interpretation of the reviewed change: siblings in the same flow, predecessors, blockers, follow-ups, backend/frontend counterparts, infrastructure work, migrations, and test or rollout cards. Do not assume the current card is the complete specification.
4. Search relevant authoritative documentation: architecture decisions, Confluence pages, repository docs, API or event contracts, schemas, runbooks, diagrams, feature flags, rollout plans, and operational guidance.
5. Search prior context when available: Codex memories, chronicles or rollout summaries, relevant chats/tasks, and Computer History. Query by ticket IDs, epic ID, service/repository name, domain terms, endpoints, events, tables, queues, feature flags, and distinctive error or field names from the diff.
6. Inspect the existing implementation and runtime contracts needed to connect the initiative to the code: entrypoints, call sites, producers/consumers, persistence, async behavior, compatibility boundaries, configuration, observability, and failure handling.

Search broadly enough to resolve the behavior touched by the diff, not every artifact in the initiative. Record material context that could not be accessed; do not silently replace missing evidence with assumptions.

## Reconcile evidence

Separate facts from inference. Give more weight to specific and current evidence than to broad or historical material:

- Executable contracts, accepted criteria, and current code or runtime behavior outrank informal summaries.
- A later explicit product decision can supersede an older document; identify the conflict and its chronology instead of choosing silently.
- Memories, chronicles, chats, and Computer History are discovery and corroboration sources. Treat them as potentially stale until confirmed against current tickets, documentation, code, or runtime evidence.
- A ticket marked complete or a passing build does not prove the end-to-end business behavior. Trace the actual data and control flow.

Derive the expected behavior as a chain: business outcome -> existing flow -> decision encoded by the change -> resulting behavior -> practical validation.

## Review the implementation

Trace each changed behavior through all affected paths, including negative and boundary cases. Verify that the diff:

- satisfies the card, epic, related-card boundaries, and documented contracts without implementing only the happy path;
- preserves compatibility with callers, consumers, stored data, messages, APIs, configuration, and rollout order;
- handles retries, idempotency, ordering, partial failure, timeouts, concurrency, acknowledgements, and recovery where the flow requires them;
- maintains authorization, validation, privacy, and trust boundaries;
- avoids meaningful correctness, security, performance, operability, or maintainability regressions;
- has tests that exercise the business rule and original failure mode, not merely the new lines;
- preserves useful observability and makes production failure diagnosable.

Do not raise PR review findings about creating, migrating, populating, or synchronizing external configuration such as `.env` values, parameters, SSM entries, or secrets. Treat those changes as operational setup outside the PR review, even when the new code depends on them. In particular, do not flag a PR merely because it does not update or prove the current values in each environment. Continue reviewing defects in the code's configuration handling when they are demonstrable with a valid configuration.

Also evaluate cohesion, coupling, responsibility boundaries, duplication, naming, complexity, and established project patterns. Cite SOLID, clean-code, or other design principles only when the change causes a concrete maintenance or behavior risk. Do not report subjective style preferences, speculative concerns, pre-existing defects unrelated to the change, or intentional behavior already supported by the evidence.

Continue through the entire diff after finding the first issue. Confirm each finding against surrounding code, call sites, tests, and business evidence. If evidence is genuinely ambiguous, frame the issue as a focused question and explain what decision or artifact would resolve it.

## Report the result

Lead with findings. Do not use `P0`, `P1`, severity labels, scores, or generic praise. Order findings by their impact on the intended business behavior, then by technical consequence.

For every finding, provide:

- `path/to/file.ext - Linhas X a Y`: what the change does, the affected scenario, why it conflicts with the expected behavior or engineering guideline, and the concrete consequence.
- `Evidência`: the card, epic, related card, documentation, contract, code path, or prior context that establishes the expectation. Link external evidence when possible and distinguish direct evidence from inference.
- `Diretriz violada`: name the business rule, acceptance criterion, contract, project convention, or technical principle being violated.
- `Recomendação de comentário`: a concise evidence-led question that places the acceptance criterion, contract, or required behavior beside the conflicting implementation and asks whether the resulting consequence violates that requirement. Frame the question so the author must reconcile the contradiction. Do not ask how the team should solve it, solicit implementation ideas, or soften a demonstrated defect with phrases such as “would it make sense to...?”.

Prefer questions that expose the failure directly, for example: “The acceptance criterion requires exclusive processing for the entire critical section, but this lease expires after 300 seconds without renewal. Wouldn't a run that exceeds the TTL allow another worker into the same section and recreate the race?” Avoid solution-seeking questions such as “How should we guarantee exclusivity?” or “Would it make sense to renew the lease?”.

Example shape:

```markdown
- `path/to/file.ts` - Linhas 18 a 31: a nova condição ignora pedidos já confirmados durante uma repetição do evento, então o mesmo pagamento pode ser liquidado duas vezes.
  - Evidência: o critério de aceite do [CARD-123](link) exige reprocessamento idempotente, e `ExistingHandler` já usa a chave do evento para preservar isso.
  - Diretriz violada: idempotência definida pelo critério de aceite e pelo contrato do consumidor.
  - Recomendação de comentário: "The acceptance criterion in `CARD-123` requires idempotent reprocessing, but this path performs the settlement before recording the event key. Wouldn't a redelivery during that interval settle the same payment twice?"
```

Keep line ranges minimal and overlapping the reviewed change whenever possible. When the defect manifests elsewhere, cite the changed line that introduces it and mention the affected call site in the explanation.

For a PR, recommendations are drafts only; never post them without the user's confirmation. For code review without a PR, ask the Socratic questions directly to the user in the findings rather than presenting them as comments for another author.

If there are no actionable findings, say so explicitly. Then summarize the business behavior verified, the evidence used, the validation performed, and any material context or runtime checks that remained unavailable. Never invent a finding to fill the report.
