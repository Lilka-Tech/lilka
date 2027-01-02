"""Unit tests for Lilka and DSH Harbor adapters (stdlib unittest only)."""

from __future__ import annotations

import asyncio
import inspect
import json
import re
import sys
import tempfile
import unittest
from dataclasses import dataclass
from pathlib import Path
from typing import Any

HARBOR_DIR = Path(__file__).resolve().parent.parent
if str(HARBOR_DIR) not in sys.path:
    sys.path.insert(0, str(HARBOR_DIR))

from dsh_agent import DshAgent, parse_dsh_output_to_harbor_metrics  # noqa: E402
from lilka_agent import (  # noqa: E402
    ATIF_FILENAME,
    AgentContext,
    DEFAULT_CONFIG_PATH,
    DEFAULT_INSTALL_TEMPLATE,
    LilkaAgent,
    OUTER_TIMEOUT_GRACE_SEC,
    TRACE_CONTAINER_PATH,
    compute_effective_cost_usd,
    load_pricing_table_from_yaml,
    parse_trace_to_harbor_metrics,
    render_install_script,
)


@dataclass
class FakeExecResult:
    return_code: int = 0
    stdout: str = ""
    stderr: str = ""


class FakeEnvironment:
    """Minimal Harbor BaseEnvironment double recording exec/upload/download calls."""

    def __init__(self, *, trace_payload: dict[str, Any] | None = None, exec_stdout: str = "", return_code: int = 0) -> None:
        self.trace_payload = trace_payload
        self.exec_stdout = exec_stdout
        self.return_code = return_code
        self.exec_calls: list[dict[str, Any]] = []
        self.uploaded_dirs: list[tuple[Path, str]] = []
        self.uploaded_files: list[tuple[Path, str]] = []
        self.downloaded_files: list[tuple[str, Path]] = []

    async def exec(
        self,
        command: str,
        cwd: str | None = None,
        env: dict[str, str] | None = None,
        timeout_sec: int | None = None,
    ) -> FakeExecResult:
        self.exec_calls.append({"command": command, "cwd": cwd, "env": env, "timeout_sec": timeout_sec})
        if command.startswith("cat ") and self.trace_payload is not None:
            return FakeExecResult(return_code=0, stdout=json.dumps(self.trace_payload), stderr="")
        return FakeExecResult(return_code=self.return_code, stdout=self.exec_stdout, stderr="")

    async def upload_dir(self, source_dir: Path, target_dir: str) -> None:
        self.uploaded_dirs.append((Path(source_dir), target_dir))

    async def upload_file(self, source_file: Path, target_path: str) -> None:
        self.uploaded_files.append((Path(source_file), target_path))

    async def download_file(self, source_path: str, target_path: Path | str) -> None:
        target = Path(target_path)
        self.downloaded_files.append((source_path, target))
        if self.trace_payload is not None and source_path.endswith(".json"):
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(json.dumps(self.trace_payload), encoding="utf-8")


def sample_canonical_trace() -> dict[str, Any]:
    return {
        "schemaVersion": 1,
        "kind": "chat",
        "status": "completed",
        "exitCode": 0,
        "startedAt": "2026-12-21T15:00:00Z",
        "completedAt": "2026-12-21T15:00:12Z",
        "durationMs": 12000,
        "provider": "anthropic",
        "model": "claude-sonnet-4-5",
        "cwd": "/workspace",
        "projectId": "11111111-1111-4111-8111-111111111111",
        "agentId": "22222222-2222-4222-8222-222222222222",
        "conversationId": "33333333-3333-4333-8333-333333333333",
        "taskId": None,
        "traceId": "44444444-4444-4444-8444-444444444444",
        "finalText": "Implemented fix and verified tests.",
        "error": None,
        "summary": {
            "inputTokens": 100000,
            "cachedInputTokens": 80000,
            "outputTokens": 10000,
            "reasoningTokens": 0,
            "totalTokens": 110000,
            "firstTurnInputTokens": 4200,
            "modelCallCount": 4,
            "toolCallCount": 7,
            "toolErrorCount": 1,
            "hookMutationCount": 2,
            "durationMs": 12000,
        },
        "selfAuthoring": {
            "created": [
                {"kind": "tool", "path": ".agents/tools/verify/run_checks.ts"},
                {"kind": "hook", "path": ".agents/hooks/tool_calling_before/guard_paths.ts"},
            ],
            "modified": [{"kind": "skill", "path": ".agents/skills/local/SKILL.md"}],
            "invokedCreatedTools": ["run_checks", "run_checks"],
            "triggeredCreatedHooks": ["guard_paths"],
        },
        "execution": {},
        "modelCalls": [
            {
                "startedAt": "2026-12-21T15:00:00Z",
                "completedAt": "2026-12-21T15:00:05Z",
                "model": "claude-sonnet-4-5",
                "text": "Authoring helper tool and running checks.",
                "usage": {"inputTokens": 40000, "cachedInputTokens": 20000, "outputTokens": 4000},
            },
            {
                "startedAt": "2026-12-21T15:00:06Z",
                "completedAt": "2026-12-21T15:00:12Z",
                "model": "claude-sonnet-4-5",
                "text": "Implemented fix and verified tests.",
                "usage": {"inputTokens": 60000, "cachedInputTokens": 60000, "outputTokens": 6000},
            },
        ],
        "events": [],
    }


class TestLilkaHarborAdapter(unittest.TestCase):
    def test_pricing_table_loads_from_config_yaml(self) -> None:
        pricing = load_pricing_table_from_yaml(DEFAULT_CONFIG_PATH)
        self.assertIn("claude-sonnet-4-5", pricing)
        self.assertEqual(pricing["claude-sonnet-4-5"]["input_per_1m"], 3.0)
        self.assertEqual(pricing["claude-sonnet-4-5"]["cache_read_per_1m"], 0.3)
        self.assertEqual(pricing["claude-sonnet-4-5"]["output_per_1m"], 15.0)
        self.assertIn("deepseek-chat", pricing)
        self.assertIn("gpt-5", pricing)

    def test_rejects_removed_base_mode_invalid_mode_and_missing_line_name(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(ValueError):
                LilkaAgent(logs_dir=tmp, model_name="anthropic/claude-sonnet-4-5", mode="base")
            with self.assertRaises(ValueError):
                LilkaAgent(logs_dir=tmp, model_name="anthropic/claude-sonnet-4-5", mode="invalid")
            with self.assertRaises(ValueError):
                LilkaAgent(logs_dir=tmp, model_name="anthropic/claude-sonnet-4-5", mode="line")

    def test_builds_exact_cli_commands_for_default_lilka_meta_and_line_modes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            meta_default = LilkaAgent(
                logs_dir=tmp,
                model_name="anthropic/claude-sonnet-4-5",
                base_url="https://proxy.example/v1",
                unrestricted_fs=True,
                timeout_sec=1200,
            )
            self.assertEqual(meta_default.mode, "meta")
            self.assertEqual(meta_default.harness_name, "lilka-meta")
            self.assertIsNone(meta_default.skills_dir)
            meta_cmd = meta_default.build_run_command("Fix the parser bug")
            self.assertEqual(meta_cmd[:2], ["lilka", "run"])
            self.assertIn("--cwd", meta_cmd)
            self.assertIn("/workspace", meta_cmd)
            self.assertIn("--provider", meta_cmd)
            self.assertIn("anthropic", meta_cmd)
            self.assertIn("--model", meta_cmd)
            self.assertIn("claude-sonnet-4-5", meta_cmd)
            self.assertIn("--base-url", meta_cmd)
            self.assertIn("https://proxy.example/v1", meta_cmd)
            self.assertIn("--no-hooks", meta_cmd)
            self.assertIn("--output", meta_cmd)
            self.assertIn("ndjson", meta_cmd)
            self.assertIn("--trace-out", meta_cmd)
            self.assertIn(TRACE_CONTAINER_PATH, meta_cmd)
            self.assertIn("--timeout", meta_cmd)
            timeout_idx = meta_cmd.index("--timeout")
            self.assertEqual(meta_cmd[timeout_idx + 1], str(int(1200 * 1000)))
            self.assertEqual(meta_default.timeout_sec, 1200)
            self.assertIn("--unrestricted-fs", meta_cmd)
            self.assertNotIn("--skills-dir", meta_cmd)
            self.assertNotIn("--tool-delivery", meta_cmd)
            self.assertNotIn("--line", meta_cmd)

            meta_explicit_skills = LilkaAgent(
                logs_dir=tmp,
                model_name="deepseek/deepseek-chat",
                mode="meta",
                skills_dir="/opt/custom-skills",
                unrestricted_fs=False,
            )
            skills_cmd = meta_explicit_skills.build_run_command("Refactor module")
            self.assertIn("--skills-dir", skills_cmd)
            self.assertIn("/opt/custom-skills", skills_cmd)
            self.assertEqual(skills_cmd[skills_cmd.index("--timeout") + 1], str(int(900 * 1000)))
            self.assertNotIn("--unrestricted-fs", skills_cmd)
            self.assertNotIn("--tool-delivery", skills_cmd)
            self.assertNotIn("--line", skills_cmd)

            line = LilkaAgent(
                logs_dir=tmp,
                model_name="openai/gpt-5",
                mode="line",
                line_name="feature-delivery-line",
                timeout_sec=450,
            )
            line_cmd = line.build_run_command("Implement feature")
            self.assertIn("--line", line_cmd)
            self.assertIn("feature-delivery-line", line_cmd)
            self.assertEqual(line_cmd[line_cmd.index("--timeout") + 1], str(int(450 * 1000)))
            self.assertNotIn("--skills-dir", line_cmd)
            self.assertNotIn("--tool-delivery", line_cmd)

    def test_emitted_cli_flags_align_with_cli_options_spec_across_all_modes(self) -> None:
        args_ts_path = HARBOR_DIR.parent.parent.parent / "src" / "cli" / "args.ts"
        args_source = args_ts_path.read_text(encoding="utf-8")
        spec_match = re.search(r"const\s+CLI_OPTIONS_SPEC\s*=\s*\{(?P<body>.*?)\}\s*as\s+const;", args_source, re.DOTALL)
        self.assertIsNotNone(spec_match, "Expected CLI_OPTIONS_SPEC declaration in src/cli/args.ts")
        spec_body = spec_match.group("body") if spec_match is not None else ""

        cli_options: dict[str, str] = {}
        for match in re.finditer(r"""['"]?([a-z][a-z0-9-]*)['"]?\s*:\s*\{\s*type:\s*['"](boolean|string)['"]""", spec_body):
            cli_options[match.group(1)] = match.group(2)
        self.assertGreater(len(cli_options), 10, "Failed to parse CLI_OPTIONS_SPEC options from src/cli/args.ts")
        cli_options.setdefault("prompt", "string")

        with tempfile.TemporaryDirectory() as tmp:
            agents = [
                LilkaAgent(
                    logs_dir=tmp,
                    model_name="anthropic/claude-sonnet-4-5",
                    base_url="https://proxy.example/v1",
                    no_hooks=True,
                    unrestricted_fs=True,
                    timeout_sec=1200,
                ),
                LilkaAgent(
                    logs_dir=tmp,
                    model_name="deepseek/deepseek-chat",
                    base_url="https://api.deepseek.example/v1",
                    mode="meta",
                    skills_dir="/opt/custom-skills",
                    no_hooks=True,
                    unrestricted_fs=False,
                    timeout_sec=900,
                ),
                LilkaAgent(
                    logs_dir=tmp,
                    model_name="openai/gpt-5",
                    base_url="https://api.openai.example/v1",
                    mode="line",
                    line_name="feature-delivery-line",
                    no_hooks=True,
                    unrestricted_fs=True,
                    timeout_sec=600,
                ),
            ]

            for agent in agents:
                argv = agent.build_run_command("Run verification task")
                self.assertEqual(argv[:2], ["lilka", "run"])
                idx = 2
                seen_flags: dict[str, str | bool] = {}
                while idx < len(argv):
                    token = argv[idx]
                    self.assertTrue(
                        token.startswith("--"),
                        f"Expected flag token in mode='{agent.mode}' at index {idx}, got {token!r}",
                    )
                    flag_name = token[2:]
                    self.assertIn(
                        flag_name,
                        cli_options,
                        f"Flag --{flag_name} emitted by mode='{agent.mode}' is missing from src/cli/args.ts",
                    )
                    option_type = cli_options[flag_name]
                    if option_type == "boolean":
                        seen_flags[flag_name] = True
                        idx += 1
                    else:
                        self.assertLess(
                            idx + 1,
                            len(argv),
                            f"String flag --{flag_name} in mode='{agent.mode}' is missing its value",
                        )
                        seen_flags[flag_name] = argv[idx + 1]
                        idx += 2

                self.assertEqual(seen_flags.get("timeout"), str(int(agent.timeout_sec * 1000)))
                self.assertEqual(seen_flags.get("output"), "ndjson")
                self.assertEqual(seen_flags.get("prompt"), "Run verification task")
                self.assertNotIn("tool-delivery", seen_flags)
                if agent.skills_dir:
                    self.assertEqual(seen_flags.get("skills-dir"), agent.skills_dir)
                else:
                    self.assertNotIn("skills-dir", seen_flags)
                if agent.mode == "line":
                    self.assertEqual(seen_flags.get("line"), "feature-delivery-line")

            zero_timeout_agent = LilkaAgent(
                logs_dir=tmp,
                model_name="anthropic/claude-sonnet-4-5",
                timeout_sec=0,
            )
            self.assertNotIn("--timeout", zero_timeout_agent.build_run_command("No timeout"))

    def test_parse_trace_to_harbor_metrics_exact_cache_cost_atif_and_meta(self) -> None:
        trace = sample_canonical_trace()
        pricing = load_pricing_table_from_yaml(DEFAULT_CONFIG_PATH)
        metrics = parse_trace_to_harbor_metrics(trace, pricing=pricing, mode="meta")

        # 20k uncached * $3/1M ($0.06) + 80k cached * $0.30/1M ($0.024) + 10k out * $15/1M ($0.15) = $0.234
        self.assertEqual(metrics["n_input_tokens"], 100000)
        self.assertEqual(metrics["n_cache_tokens"], 80000)
        self.assertEqual(metrics["n_output_tokens"], 10000)
        self.assertAlmostEqual(metrics["cost_usd"], 0.234, places=6)

        lilka_meta = metrics["lilka_meta"]
        self.assertEqual(lilka_meta["artifacts_created"], 2)
        self.assertEqual(lilka_meta["artifacts_modified"], 1)
        # Deduplicated: run_checks (1) + guard_paths (1) = 2
        self.assertEqual(lilka_meta["artifacts_invoked"], 2)
        self.assertEqual(lilka_meta["first_turn_input_tokens"], 4200)
        self.assertEqual(lilka_meta["hook_mutations"], 2)
        self.assertEqual(lilka_meta["artifact_utilization_rate"], 1.0)

        trajectory = metrics["trajectory"]
        self.assertEqual(trajectory["schema_version"], "ATIF-v1.4")
        self.assertEqual(trajectory["session_id"], "44444444-4444-4444-8444-444444444444")
        self.assertEqual(trajectory["agent"]["name"], "lilka-meta")
        self.assertEqual(len(trajectory["steps"]), 2)
        self.assertEqual(trajectory["final_metrics"]["total_prompt_tokens"], 100000)
        self.assertEqual(trajectory["final_metrics"]["total_cached_tokens"], 80000)
        self.assertAlmostEqual(trajectory["final_metrics"]["total_cost_usd"], 0.234, places=6)

    def test_lilka_agent_run_populates_context_and_writes_atif(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            logs_dir = Path(tmp) / "logs"
            env = FakeEnvironment(trace_payload=sample_canonical_trace())
            agent = LilkaAgent(
                logs_dir=logs_dir,
                model_name="anthropic/claude-sonnet-4-5",
                mode="meta",
                skills_dir=Path(tmp),
            )
            ctx = AgentContext()
            asyncio.run(agent.run("Solve the issue", env, ctx))

            self.assertEqual(ctx.n_input_tokens, 100000)
            self.assertEqual(ctx.n_cache_tokens, 80000)
            self.assertEqual(ctx.n_output_tokens, 10000)
            self.assertAlmostEqual(ctx.cost_usd or 0.0, 0.234, places=6)
            self.assertEqual(ctx.metadata["lilka_meta"]["artifacts_created"], 2)

            atif_file = logs_dir / ATIF_FILENAME
            self.assertTrue(atif_file.is_file())
            atif_data = json.loads(atif_file.read_text(encoding="utf-8"))
            self.assertEqual(atif_data["schema_version"], "ATIF-v1.4")
            self.assertEqual(len(env.exec_calls), 1)
            self.assertEqual(env.exec_calls[0]["timeout_sec"], 900 + OUTER_TIMEOUT_GRACE_SEC)
            self.assertEqual(OUTER_TIMEOUT_GRACE_SEC, 45)
            self.assertIn("--timeout 900000", env.exec_calls[0]["command"])
            self.assertIn("--trace-out /logs/agent/lilka-trace.json", env.exec_calls[0]["command"])

    def test_lilka_agent_run_leaves_outer_timeout_uncapped_when_timeout_sec_is_zero(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            logs_dir = Path(tmp) / "logs"
            env = FakeEnvironment(trace_payload=sample_canonical_trace())
            agent = LilkaAgent(
                logs_dir=logs_dir,
                model_name="google/gemini-3-flash-preview",
                timeout_sec=0,
            )
            ctx = AgentContext()
            asyncio.run(agent.run("Solve without timeout", env, ctx))

            self.assertEqual(len(env.exec_calls), 1)
            self.assertIsNone(env.exec_calls[0]["timeout_sec"])
            self.assertNotIn("--timeout", env.exec_calls[0]["command"])

    def test_install_template_contains_required_directives(self) -> None:
        rendered = render_install_script(DEFAULT_INSTALL_TEMPLATE, {"lilka_include_bun": "1"})
        for expected in (
            "LILKA_CLI_INCLUDE_BUN=",
            "/opt/lilka-cli",
            "/usr/local/bin/lilka",
            "SHELL=/bin/bash",
            "LILKA_DISABLE_BACKGROUND_MODEL_SYNC=true",
            "LILKA_DISABLE_DEFAULT_HOOKS=true",
            "lilka bootstrap --data-dir",
            "/opt/lilka-data",
            "/opt/lilka-agents",
        ):
            self.assertIn(expected, rendered)

    def test_setup_uploads_local_tarball_before_running_installer(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tarball = Path(tmp) / "lilka-cli-linux-arm64.tar.gz"
            tarball.write_bytes(b"fake-tarball")
            env = FakeEnvironment()
            agent = LilkaAgent(
                logs_dir=Path(tmp) / "logs",
                model_name="google/gemini-3-flash-preview",
                lilka_tarball_path=tarball,
            )
            asyncio.run(agent.setup(env))
            self.assertEqual(env.uploaded_files, [(tarball, "/tmp/lilka-cli-upload.tar.gz")])
            self.assertEqual(len(env.exec_calls), 1)
            self.assertIn("/tmp/lilka-cli-upload.tar.gz", env.exec_calls[0]["command"])

    def test_removes_tool_delivery_and_preserves_diagnostics_and_child_traces(self) -> None:
        self.assertNotIn("tool_delivery", inspect.signature(LilkaAgent.__init__).parameters)
        with tempfile.TemporaryDirectory() as tmp:
            agent = LilkaAgent(
                logs_dir=tmp,
                model_name="google/gemini-3-flash-preview",
            )
            cmd = agent.build_run_command("Build feature")
            self.assertNotIn("--tool-delivery", cmd)
            self.assertNotIn("--skills-dir", cmd)

            trace = sample_canonical_trace()
            trace["diagnostics"] = {
                "bootAndTeardownMs": 1200,
                "llmWaitMs": 9500,
                "toolExecMs": 1300,
                "retryCount": 1,
                "reworkCount": 2,
                "toolErrorsByCategory": {"validation": 1},
            }
            trace["childTraces"] = [{"taskId": "child-1"}, {"taskId": "child-2"}]
            metrics = parse_trace_to_harbor_metrics(trace)
            self.assertEqual(metrics["lilka_meta"]["mode"], "meta")
            self.assertEqual(metrics["lilka_meta"]["child_trace_count"], 2)
            self.assertEqual(metrics["lilka_meta"]["diagnostics"]["retry_count"], 1)
            self.assertEqual(metrics["lilka_meta"]["diagnostics"]["rework_count"], 2)
            self.assertEqual(metrics["lilka_meta"]["diagnostics"]["tool_errors_by_category"], {"validation": 1})
            self.assertEqual(metrics["trajectory"]["final_metrics"]["extra"]["child_trace_count"], 2)
            self.assertEqual(metrics["trajectory"]["final_metrics"]["extra"]["rework_count"], 2)


class TestDshHarborAdapter(unittest.TestCase):
    def test_dsh_command_and_env_parity(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            agent = DshAgent(
                logs_dir=tmp,
                model_name="deepseek/deepseek-chat",
                base_url="https://api.deepseek.example/v1",
                timeout_sec=600,
                use_npx=True,
            )
            cmd = agent.build_run_command("Run migration")
            self.assertEqual(cmd[:3], ["npx", "--yes", "@deepseek-ai/dsh"])
            self.assertIn("--provider", cmd)
            self.assertIn("deepseek", cmd)
            self.assertIn("--model", cmd)
            self.assertIn("deepseek-chat", cmd)
            self.assertIn("--base-url", cmd)
            self.assertIn("https://api.deepseek.example/v1", cmd)

            env = agent.build_env()
            self.assertEqual(env["DSH_MODEL"], "deepseek-chat")
            self.assertEqual(env["DSH_PROVIDER"], "deepseek")
            self.assertEqual(env["DSH_BASE_URL"], "https://api.deepseek.example/v1")

    def test_parse_dsh_ndjson_to_normalized_metrics(self) -> None:
        ndjson = "\n".join(
            [
                json.dumps(
                    {
                        "type": "turn",
                        "session_id": "dsh-42",
                        "usage": {"prompt_tokens": 50000, "prompt_cache_hit_tokens": 30000, "completion_tokens": 5000},
                        "text": "Investigating workspace.",
                    }
                ),
                json.dumps({"type": "tool_call", "name": "bash"}),
                json.dumps(
                    {
                        "type": "turn",
                        "usage": {"prompt_tokens": 50000, "prompt_cache_hit_tokens": 40000, "completion_tokens": 5000},
                        "text": "Completed fix.",
                    }
                ),
            ]
        )
        pricing = load_pricing_table_from_yaml(DEFAULT_CONFIG_PATH)
        metrics = parse_dsh_output_to_harbor_metrics(
            ndjson,
            model_name="deepseek/deepseek-chat",
            pricing=pricing,
            exit_code=0,
            duration_ms=8500,
        )
        # 30k uncached * $0.27/1M ($0.0081) + 70k cached * $0.07/1M ($0.0049) + 10k out * $1.10/1M ($0.011) = $0.024
        expected_cost = compute_effective_cost_usd(
            input_tokens=100000,
            cached_input_tokens=70000,
            output_tokens=10000,
            pricing=pricing["deepseek-chat"],
        )
        self.assertEqual(metrics["n_input_tokens"], 100000)
        self.assertEqual(metrics["n_cache_tokens"], 70000)
        self.assertEqual(metrics["n_output_tokens"], 10000)
        self.assertAlmostEqual(metrics["cost_usd"], expected_cost, places=6)
        self.assertAlmostEqual(metrics["cost_usd"], 0.024, places=6)
        self.assertEqual(metrics["harness_meta"]["first_turn_input_tokens"], 50000)
        self.assertEqual(metrics["harness_meta"]["tool_call_count"], 1)
        self.assertEqual(metrics["trajectory"]["schema_version"], "ATIF-v1.4")
        self.assertEqual(metrics["trajectory"]["agent"]["name"], "dsh")

    def test_dsh_agent_run_populates_context_and_writes_atif(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            logs_dir = Path(tmp) / "dsh-logs"
            payload = json.dumps(
                {
                    "session_id": "dsh-99",
                    "usage": {"input_tokens": 20000, "cached_input_tokens": 10000, "output_tokens": 2000},
                    "finalText": "Done",
                }
            )
            env = FakeEnvironment(exec_stdout=payload, return_code=0)
            agent = DshAgent(logs_dir=logs_dir, model_name="deepseek/deepseek-chat")
            ctx = AgentContext()
            asyncio.run(agent.run("Check files", env, ctx))

            self.assertEqual(ctx.n_input_tokens, 20000)
            self.assertEqual(ctx.n_cache_tokens, 10000)
            self.assertEqual(ctx.n_output_tokens, 2000)
            self.assertTrue((logs_dir / ATIF_FILENAME).is_file())


if __name__ == "__main__":
    unittest.main()
