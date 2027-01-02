"""Harbor agent adapter for @deepseek-ai/dsh under the same provider/model/env contract as LilkaAgent."""

from __future__ import annotations

import json
import os
import shlex
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Mapping

try:
    from .lilka_agent import (
        ATIF_FILENAME,
        AgentContext,
        BaseAgent,
        PROVIDER_ENV_KEYS,
        compute_effective_cost_usd,
        load_pricing_table_from_yaml,
        resolve_model_pricing,
        split_provider_and_model,
    )
except ImportError:  # pragma: no cover - direct script/module import path
    from lilka_agent import (  # type: ignore[no-redef]
        ATIF_FILENAME,
        AgentContext,
        BaseAgent,
        PROVIDER_ENV_KEYS,
        compute_effective_cost_usd,
        load_pricing_table_from_yaml,
        resolve_model_pricing,
        split_provider_and_model,
    )

DSH_ADAPTER_VERSION = "0.2.0"
DSH_PACKAGE = "@deepseek-ai/dsh"
DSH_LOG_CONTAINER_PATH = "/logs/agent/dsh-output.jsonl"


def _safe_int(value: Any, default: int = 0) -> int:
    if isinstance(value, bool):
        return default
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _extract_usage_fields(obj: Mapping[str, Any]) -> tuple[int, int, int, int, int]:
    """Extracts (input_tokens, cached_input_tokens, cache_write_tokens, output_tokens, reasoning_tokens) from common LLM/DSH payload shapes."""
    usage = obj.get("usage")
    if not isinstance(usage, Mapping):
        usage = obj.get("token_usage") if isinstance(obj.get("token_usage"), Mapping) else obj

    input_tokens = _safe_int(
        usage.get(
            "inputTokens",
            usage.get("input_tokens", usage.get("prompt_tokens", usage.get("promptTokens", 0))),
        )
    )
    cached_tokens = _safe_int(
        usage.get(
            "cachedInputTokens",
            usage.get(
                "cached_input_tokens",
                usage.get(
                    "cache_read_input_tokens",
                    usage.get("prompt_cache_hit_tokens", usage.get("cached_tokens", 0)),
                ),
            ),
        )
    )
    if cached_tokens == 0 and isinstance(usage.get("prompt_tokens_details"), Mapping):
        cached_tokens = _safe_int(usage["prompt_tokens_details"].get("cached_tokens", 0))

    cache_write_tokens = _safe_int(
        usage.get("cacheWriteTokens", usage.get("cache_creation_input_tokens", 0))
    )
    output_tokens = _safe_int(
        usage.get(
            "outputTokens",
            usage.get("output_tokens", usage.get("completion_tokens", usage.get("completionTokens", 0))),
        )
    )
    reasoning_tokens = _safe_int(
        usage.get("reasoningTokens", usage.get("reasoning_tokens", 0))
    )
    if reasoning_tokens == 0 and isinstance(usage.get("completion_tokens_details"), Mapping):
        reasoning_tokens = _safe_int(usage["completion_tokens_details"].get("reasoning_tokens", 0))

    return (input_tokens, cached_tokens, cache_write_tokens, output_tokens, reasoning_tokens)


def parse_dsh_output_to_harbor_metrics(
    raw_output: str | Mapping[str, Any],
    *,
    model_name: str | None = None,
    provider: str | None = None,
    pricing: Mapping[str, Any] | None = None,
    exit_code: int = 0,
    duration_ms: int = 0,
) -> dict[str, Any]:
    """Parses JSON or NDJSON output from @deepseek-ai/dsh into the same normalized Harbor/ATIF structure as LilkaAgent."""
    resolved_provider, bare_model = split_provider_and_model(model_name, explicit_provider=provider)
    model_label = (
        f"{resolved_provider}/{bare_model}"
        if resolved_provider and bare_model
        else (bare_model or resolved_provider or "unknown")
    )
    model_pricing = resolve_model_pricing(model_label, pricing)

    records: list[Mapping[str, Any]] = []
    final_text_parts: list[str] = []

    if isinstance(raw_output, Mapping):
        records.append(raw_output)
    else:
        text = (raw_output or "").strip()
        if text:
            try:
                parsed_whole = json.loads(text)
                if isinstance(parsed_whole, Mapping):
                    records.append(parsed_whole)
                elif isinstance(parsed_whole, list):
                    records.extend(item for item in parsed_whole if isinstance(item, Mapping))
            except json.JSONDecodeError:
                for line in text.splitlines():
                    candidate = line.strip()
                    if not candidate:
                        continue
                    try:
                        item = json.loads(candidate)
                        if isinstance(item, Mapping):
                            records.append(item)
                        else:
                            final_text_parts.append(candidate)
                    except json.JSONDecodeError:
                        final_text_parts.append(candidate)

    total_input = 0
    total_cached = 0
    total_cache_write = 0
    total_output = 0
    total_reasoning = 0
    first_turn_input_tokens = 0
    model_call_count = 0
    tool_call_count = 0
    tool_error_count = 0
    parsed_duration_ms = duration_ms
    session_id = "dsh-session"
    steps: list[dict[str, Any]] = []

    for rec in records:
        if rec.get("sessionId") or rec.get("session_id"):
            session_id = str(rec.get("sessionId") or rec.get("session_id"))
        if rec.get("durationMs") or rec.get("duration_ms"):
            parsed_duration_ms = _safe_int(rec.get("durationMs", rec.get("duration_ms", parsed_duration_ms)), parsed_duration_ms)

        # Single summary object with nested steps/turns
        nested_steps = rec.get("steps") if isinstance(rec.get("steps"), list) else rec.get("turns")
        if isinstance(nested_steps, list) and nested_steps:
            for idx, step_obj in enumerate(nested_steps, start=1):
                if not isinstance(step_obj, Mapping):
                    continue
                in_t, cache_t, cw_t, out_t, reas_t = _extract_usage_fields(step_obj)
                if in_t > 0 or out_t > 0:
                    model_call_count += 1
                    if first_turn_input_tokens == 0 and in_t > 0:
                        first_turn_input_tokens = in_t
                    total_input += in_t
                    total_cached += cache_t
                    total_cache_write += cw_t
                    total_output += out_t
                    total_reasoning += reas_t
                if isinstance(step_obj.get("tool_calls"), list):
                    tool_call_count += len(step_obj["tool_calls"])
                elif isinstance(step_obj.get("toolCalls"), list):
                    tool_call_count += len(step_obj["toolCalls"])
                if step_obj.get("error") or step_obj.get("toolStatus") == "error":
                    tool_error_count += 1
                step_cost = compute_effective_cost_usd(
                    input_tokens=in_t,
                    cached_input_tokens=cache_t,
                    output_tokens=out_t,
                    reasoning_tokens=reas_t,
                    cache_write_tokens=cw_t,
                    pricing=model_pricing,
                )
                steps.append(
                    {
                        "step_id": len(steps) + 1,
                        "timestamp": step_obj.get("timestamp") or datetime.now(timezone.utc).isoformat(),
                        "source": "agent",
                        "model_name": str(step_obj.get("model") or model_label),
                        "message": str(step_obj.get("message") or step_obj.get("text") or ""),
                        "metrics": {
                            "prompt_tokens": in_t,
                            "completion_tokens": max(out_t, reas_t),
                            "cached_tokens": cache_t,
                            "cost_usd": step_cost,
                        },
                    }
                )
            continue

        in_t, cache_t, cw_t, out_t, reas_t = _extract_usage_fields(rec)
        if in_t > 0 or out_t > 0 or reas_t > 0:
            model_call_count += 1
            if first_turn_input_tokens == 0 and in_t > 0:
                first_turn_input_tokens = in_t
            total_input += in_t
            total_cached += cache_t
            total_cache_write += cw_t
            total_output += out_t
            total_reasoning += reas_t
            step_cost = compute_effective_cost_usd(
                input_tokens=in_t,
                cached_input_tokens=cache_t,
                output_tokens=out_t,
                reasoning_tokens=reas_t,
                cache_write_tokens=cw_t,
                pricing=model_pricing,
            )
            steps.append(
                {
                    "step_id": len(steps) + 1,
                    "timestamp": rec.get("timestamp") or datetime.now(timezone.utc).isoformat(),
                    "source": "agent",
                    "model_name": str(rec.get("model") or model_label),
                    "message": str(rec.get("text") or rec.get("message") or rec.get("finalText") or ""),
                    "metrics": {
                        "prompt_tokens": in_t,
                        "completion_tokens": max(out_t, reas_t),
                        "cached_tokens": cache_t,
                        "cost_usd": step_cost,
                    },
                }
            )

        event_type = str(rec.get("type") or rec.get("event") or "").lower()
        if event_type in ("tool_call", "tool_calling_before", "tool_use"):
            tool_call_count += 1
        elif event_type in ("tool_error", "tool_calling_error"):
            tool_error_count += 1
        elif isinstance(rec.get("toolCallCount"), int):
            tool_call_count += rec["toolCallCount"]
        if isinstance(rec.get("toolErrorCount"), int):
            tool_error_count += rec["toolErrorCount"]

        if isinstance(rec.get("text"), str) and rec["text"]:
            final_text_parts.append(rec["text"])
        elif isinstance(rec.get("finalText"), str) and rec["finalText"]:
            final_text_parts.append(rec["finalText"])

    billable_output = max(total_output, total_reasoning)
    cost_usd = compute_effective_cost_usd(
        input_tokens=total_input,
        cached_input_tokens=total_cached,
        output_tokens=total_output,
        reasoning_tokens=total_reasoning,
        cache_write_tokens=total_cache_write,
        pricing=model_pricing,
    )

    if not steps:
        steps.append(
            {
                "step_id": 1,
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "source": "agent",
                "model_name": model_label,
                "message": "\n".join(final_text_parts),
                "metrics": {
                    "prompt_tokens": total_input,
                    "completion_tokens": billable_output,
                    "cached_tokens": total_cached,
                    "cost_usd": cost_usd,
                },
            }
        )

    harness_meta: dict[str, Any] = {
        "mode": "dsh",
        "status": "completed" if exit_code == 0 else "failed",
        "exit_code": exit_code,
        "artifacts_created": 0,
        "artifacts_modified": 0,
        "artifacts_invoked": 0,
        "artifact_utilization_rate": 0.0,
        "first_turn_input_tokens": first_turn_input_tokens,
        "hook_mutations": 0,
        "model_call_count": model_call_count,
        "tool_call_count": tool_call_count,
        "tool_error_count": tool_error_count,
        "duration_ms": parsed_duration_ms,
    }

    trajectory: dict[str, Any] = {
        "schema_version": "ATIF-v1.4",
        "session_id": session_id,
        "agent": {
            "name": "dsh",
            "version": DSH_ADAPTER_VERSION,
            "model_name": model_label,
            "extra": {
                "harness_meta": harness_meta,
            },
        },
        "steps": steps,
        "final_metrics": {
            "total_prompt_tokens": total_input,
            "total_completion_tokens": billable_output,
            "total_cached_tokens": total_cached,
            "total_cost_usd": cost_usd,
            "total_steps": len(steps),
            "duration_ms": parsed_duration_ms,
            "extra": {
                "first_turn_input_tokens": first_turn_input_tokens,
                "model_call_count": model_call_count,
                "tool_call_count": tool_call_count,
                "tool_error_count": tool_error_count,
                "artifacts_created": 0,
                "artifacts_invoked": 0,
            },
        },
    }

    agent_context_fields = {
        "n_input_tokens": total_input,
        "n_cache_tokens": total_cached,
        "n_output_tokens": billable_output,
        "cost_usd": cost_usd,
    }

    return {
        **agent_context_fields,
        "agent_context": agent_context_fields,
        "trajectory": trajectory,
        "harness_meta": harness_meta,
    }


class DshAgent(BaseAgent):
    """Harbor adapter for @deepseek-ai/dsh sharing the identical provider/model/base_url contract."""

    def __init__(
        self,
        logs_dir: Path | str,
        model_name: str | None = None,
        *,
        provider: str | None = None,
        base_url: str | None = None,
        timeout_sec: int = 900,
        cwd: str = "/workspace",
        use_npx: bool = False,
        dsh_binary: str = "dsh",
        pricing_table: Mapping[str, Mapping[str, float]] | None = None,
        **kwargs: Any,
    ) -> None:
        super().__init__(logs_dir=Path(logs_dir), model_name=model_name, **kwargs)
        self.logs_dir = Path(logs_dir)
        self.provider, self.bare_model = split_provider_and_model(model_name, explicit_provider=provider)
        self.base_url = base_url
        self.timeout_sec = int(timeout_sec)
        self.cwd = cwd
        self.use_npx = bool(use_npx)
        self.dsh_binary = dsh_binary
        self.pricing_table = dict(pricing_table) if pricing_table is not None else load_pricing_table_from_yaml()

    @staticmethod
    def name() -> str:
        return "dsh"

    def version(self) -> str | None:
        return DSH_ADAPTER_VERSION

    def _resolve_api_key(self) -> str | None:
        if self.provider:
            for key in PROVIDER_ENV_KEYS.get(self.provider, ()):
                if key.endswith("_API_KEY") and os.environ.get(key):
                    return os.environ[key]
        for fallback in ("DEEPSEEK_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "DSH_API_KEY"):
            if os.environ.get(fallback):
                return os.environ[fallback]
        return None

    def build_env(self, extra_env: Mapping[str, str] | None = None) -> dict[str, str]:
        """Forwards the identical provider API key, model, and base URL into @deepseek-ai/dsh."""
        env: dict[str, str] = {
            "SHELL": "/bin/bash",
        }
        for key in (
            "DEEPSEEK_API_KEY",
            "DEEPSEEK_BASE_URL",
            "OPENAI_API_KEY",
            "OPENAI_BASE_URL",
            "ANTHROPIC_API_KEY",
            "ANTHROPIC_BASE_URL",
            "OPENROUTER_API_KEY",
            "OPENROUTER_BASE_URL",
        ):
            val = os.environ.get(key)
            if val:
                env[key] = val

        api_key = self._resolve_api_key()
        if api_key:
            env["DSH_API_KEY"] = api_key
        if self.bare_model:
            env["DSH_MODEL"] = self.bare_model
        if self.provider:
            env["DSH_PROVIDER"] = self.provider
        if self.base_url:
            env["DSH_BASE_URL"] = self.base_url
            env["OPENAI_BASE_URL"] = self.base_url
            if self.provider == "deepseek":
                env["DEEPSEEK_BASE_URL"] = self.base_url
            elif self.provider == "anthropic":
                env["ANTHROPIC_BASE_URL"] = self.base_url

        if extra_env:
            env.update(extra_env)
        return env

    def build_run_command(self, instruction: str, *, cwd: str | None = None) -> list[str]:
        """Builds the argv command for preinstalled `dsh` or `npx --yes @deepseek-ai/dsh`."""
        argv: list[str] = ["npx", "--yes", DSH_PACKAGE] if self.use_npx else [self.dsh_binary]
        argv.extend(["--cwd", cwd or self.cwd])
        if self.provider:
            argv.extend(["--provider", self.provider])
        if self.bare_model:
            argv.extend(["--model", self.bare_model])
        if self.base_url:
            argv.extend(["--base-url", self.base_url])
        argv.extend(["--output", "json"])
        if self.timeout_sec > 0:
            argv.extend(["--timeout", str(self.timeout_sec)])
        argv.extend(["--prompt", instruction])
        return argv

    def build_shell_command(
        self,
        instruction: str,
        *,
        cwd: str | None = None,
        log_path: str = DSH_LOG_CONTAINER_PATH,
    ) -> str:
        """Builds the container shell command with automatic fallback from preinstalled `dsh` to `npx @deepseek-ai/dsh`."""
        mkdir_cmd = shlex.join(["mkdir", "-p", str(Path(log_path).parent)])
        if self.use_npx:
            cmd = shlex.join(self.build_run_command(instruction, cwd=cwd))
            return f"{mkdir_cmd} && {cmd} | tee {shlex.quote(log_path)}"

        direct = shlex.join(self.build_run_command(instruction, cwd=cwd))
        npx_fallback = shlex.join(["npx", "--yes", DSH_PACKAGE, *self.build_run_command(instruction, cwd=cwd)[1:]])
        return (
            f"{mkdir_cmd} && "
            f"(if command -v {shlex.quote(self.dsh_binary)} >/dev/null 2>&1; then {direct}; else {npx_fallback}; fi) "
            f"| tee {shlex.quote(log_path)}"
        )

    async def setup(self, environment: Any) -> None:
        """Installs @deepseek-ai/dsh globally if `dsh` is not already installed."""
        install_script = (
            "set -euo pipefail; "
            f"if ! command -v {shlex.quote(self.dsh_binary)} >/dev/null 2>&1; then "
            f"  if command -v npm >/dev/null 2>&1; then npm install -g {DSH_PACKAGE}; "
            f"  elif command -v bun >/dev/null 2>&1; then bun add -g {DSH_PACKAGE}; "
            "  else echo 'Neither npm nor bun is available to install @deepseek-ai/dsh' >&2; exit 1; fi; "
            "fi"
        )
        result = await environment.exec(
            command=f"bash -lc {shlex.quote(install_script)}",
            env=self.build_env(),
            timeout_sec=max(300, self.timeout_sec),
        )
        return_code = getattr(result, "return_code", getattr(result, "returncode", 0))
        if return_code != 0:
            stderr = getattr(result, "stderr", "")
            raise RuntimeError(f"DSH setup failed with exit code {return_code}: {stderr}")

    async def run(self, instruction: str, environment: Any, context: AgentContext) -> None:
        """Executes @deepseek-ai/dsh in the Harbor container and records normalized metrics + ATIF trajectory."""
        self.logs_dir.mkdir(parents=True, exist_ok=True)
        started = datetime.now(timezone.utc)
        exec_result = await environment.exec(
            command=self.build_shell_command(instruction),
            cwd=self.cwd,
            env=self.build_env(),
            timeout_sec=self.timeout_sec,
        )
        elapsed_ms = int((datetime.now(timezone.utc) - started).total_seconds() * 1000)
        exit_code = _safe_int(getattr(exec_result, "return_code", getattr(exec_result, "returncode", 1)), default=1)
        stdout = str(getattr(exec_result, "stdout", "") or "")

        local_log = self.logs_dir / Path(DSH_LOG_CONTAINER_PATH).name
        if not stdout.strip() and hasattr(environment, "download_file"):
            try:
                await environment.download_file(DSH_LOG_CONTAINER_PATH, local_log)
                if local_log.is_file():
                    stdout = local_log.read_text(encoding="utf-8")
            except Exception:
                pass
        elif stdout:
            local_log.write_text(stdout, encoding="utf-8")

        metrics = parse_dsh_output_to_harbor_metrics(
            stdout,
            model_name=self.bare_model,
            provider=self.provider,
            pricing=self.pricing_table,
            exit_code=exit_code,
            duration_ms=elapsed_ms,
        )
        context.n_input_tokens = metrics["n_input_tokens"]
        context.n_cache_tokens = metrics["n_cache_tokens"]
        context.n_output_tokens = metrics["n_output_tokens"]
        context.cost_usd = metrics["cost_usd"]
        if hasattr(context, "metadata"):
            existing_meta = getattr(context, "metadata", None)
            meta_dict = dict(existing_meta) if isinstance(existing_meta, Mapping) else {}
            meta_dict["harness_meta"] = metrics["harness_meta"]
            context.metadata = meta_dict

        atif_path = self.logs_dir / ATIF_FILENAME
        atif_path.write_text(json.dumps(metrics["trajectory"], indent=2) + "\n", encoding="utf-8")


__all__ = [
    "DSH_ADAPTER_VERSION",
    "DSH_LOG_CONTAINER_PATH",
    "DSH_PACKAGE",
    "DshAgent",
    "parse_dsh_output_to_harbor_metrics",
]
