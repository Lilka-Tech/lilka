#!/usr/bin/env python3
"""Loopback-only System One HTTP adapter for a local Laya MLX checkpoint."""

from __future__ import annotations

import argparse
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any


def validate_request(payload: Any) -> tuple[Any, dict[str, Any]]:
    if not isinstance(payload, dict):
        raise ValueError("request body must be an object")
    state = payload.get("state")
    questions = payload.get("questions")
    if not isinstance(state, (str, dict, list)):
        raise ValueError("state must be a string, object, or array")
    if not isinstance(questions, dict) or not questions:
        raise ValueError("questions must be a non-empty object")
    for question_id, question in questions.items():
        if not isinstance(question_id, str) or not question_id:
            raise ValueError("question ids must be non-empty strings")
        if not isinstance(question, dict) or question.get("type") not in {"choice", "score", "noul"}:
            raise ValueError(f"question {question_id} has an unsupported type")
        criteria = question.get("criteria")
        if not isinstance(criteria, (dict, list)) or not criteria:
            raise ValueError(f"question {question_id} must define criteria")
    return state, questions


def create_handler(agent: Any, model_path: Path) -> type[BaseHTTPRequestHandler]:
    inference_lock = threading.Lock()

    class LayaHandler(BaseHTTPRequestHandler):
        server_version = "LilkaLayaSystemOne/1"

        def do_GET(self) -> None:  # noqa: N802 - BaseHTTPRequestHandler API
            if self.path != "/health":
                self._json(404, {"error": "not_found"})
                return
            self._json(200, {"status": "ok", "engine": "laya", "checkpoint": model_path.name, "modelPath": str(model_path)})

        def do_POST(self) -> None:  # noqa: N802 - BaseHTTPRequestHandler API
            if self.path != "/v1/systemone":
                self._json(404, {"error": "not_found"})
                return
            try:
                content_length = int(self.headers.get("content-length", "0"))
                if content_length < 1 or content_length > 1_048_576:
                    raise ValueError("request body must be between 1 and 1048576 bytes")
                payload = json.loads(self.rfile.read(content_length))
                state, questions = validate_request(payload)
                started = time.perf_counter()
                with inference_lock:
                    result = agent.predict(state, questions)
                requested_model = payload.get("model")
                result["model"] = requested_model if isinstance(requested_model, str) and requested_model else model_path.name
                result["duration_ms"] = round((time.perf_counter() - started) * 1000, 3)
                self._json(200, result)
            except (ValueError, json.JSONDecodeError) as error:
                self._json(400, {"error": "invalid_request", "message": str(error)})
            except Exception as error:  # keep model/runtime errors explicit without a traceback response
                self._json(500, {"error": "inference_failed", "message": str(error)})

        def log_message(self, format: str, *args: Any) -> None:
            print(f"laya-system-one {self.address_string()} {format % args}", flush=True)

        def _json(self, status: int, payload: dict[str, Any]) -> None:
            body = json.dumps(payload, separators=(",", ":")).encode()
            self.send_response(status)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    return LayaHandler


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", required=True, type=Path)
    parser.add_argument("--host", default="127.0.0.1", choices=("127.0.0.1", "localhost"))
    parser.add_argument("--port", default=1235, type=int)
    args = parser.parse_args()

    import laya_mlx as laya

    model_path = args.model.expanduser().resolve(strict=True)
    agent = laya.load(model_path)
    server = ThreadingHTTPServer((args.host, args.port), create_handler(agent, model_path))
    print(f"Laya System One ready at http://{args.host}:{args.port}/v1/systemone ({model_path})", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
