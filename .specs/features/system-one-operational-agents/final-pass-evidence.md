# Final Global Gate Evidence

**Date:** 2026-09-22  
**Scope:** T32 global gate reconciliation after T37 and repository-wide repair  
**Status:** implementation evidence complete; independent verifier owns the final verdict

## Business behavior

One unchanged persisted operational Agent, policy, capability catalog and Laya provider completed the same four-use-case Harness against real transports: an authorized current-user Jira read through MCP, bounded discovery of a named workspace folder, read-only Git status and retrieval of relevant project knowledge. The trace retained typed decisions, argument provenance, effect identity, structured results and zero System 2 generation.

## Gate results

| Gate | Result | Evidence |
| --- | --- | --- |
| Repository check | PASS | `bun run check`; runtime policy, TypeScript, Biome baseline, Knip, dependency-cruiser (0 violations), React Doctor 100, NestJS Doctor 94 and Fallow 66.9; `/tmp/s1oa-final-check.log` |
| Production build | PASS | `bun run build`; client, website and server bundles; `/tmp/s1oa-final-build.log` |
| Full suite | PASS | `LILKA_TEST_RUN_MUTATION=false bun run test`; 1253/1253 batches; mutation intentionally covered by the separate feature sensor; `/tmp/s1oa-final-full.log` |
| Feature aggregate | PASS | 1153 pass, 18 existing opt-in skips, 0 fail, 4277 assertions across 152 files; `/tmp/s1oa-final-aggregate.log` |
| Firefox | PASS | 6/6 operational strategy tests; `/tmp/s1oa-final-firefox.log` |
| Real Laya and live Jira | PASS | 1 test, 21 assertions, four DONE outcomes; `/tmp/s1oa-final-real.log` |

## Real external read boundary

The test opened its relay before the Jira request. Access Broker discovered `atlassian-dgo-jira/jira_get`, then executed one bounded JQL GET for at most five unresolved `ECD` keys assigned to the authenticated user. Only issue keys crossed the relay. No comment, transition, issue mutation or other external write occurred.

## Integrity

The global repairs removed structural, formatting and isolation defects rather than weakening assertions. The full manifest remains 1253 batches; the feature aggregate retains the 18 documented opt-in skips. Final acceptance is not claimed here: `validation.md` must be replaced by a fresh independent verifier after reviewing the current source, spec, sensor and these gates.
