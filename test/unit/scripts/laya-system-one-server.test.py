import importlib.util
import json
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path


SERVER_PATH = Path(__file__).parents[3] / "scripts" / "laya-system-one" / "server.py"
SPEC = importlib.util.spec_from_file_location("laya_system_one_server", SERVER_PATH)
MODULE = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(MODULE)


class FakeAgent:
    def predict(self, state, questions):
        assert state == {"incident": "deployment failed"}
        assert list(questions) == ["action"]
        return {
            "model": "laya-test",
            "answers": {
                "action": {
                    "type": "choice",
                    "choice": "investigate",
                    "confidence": 0.9,
                    "probabilities": {"investigate": 0.9, "finish": 0.1},
                }
            },
        }


class LayaSystemOneServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(
            ("127.0.0.1", 0), MODULE.create_handler(FakeAgent(), Path("/models/laya-mlx"))
        )
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=2)

    def request(self, path, payload=None):
        data = None if payload is None else json.dumps(payload).encode()
        request = urllib.request.Request(
            self.base_url + path,
            data=data,
            headers={"content-type": "application/json"},
            method="GET" if payload is None else "POST",
        )
        try:
            response = urllib.request.urlopen(request)
        except urllib.error.HTTPError as error:
            response = error
        return response.status, json.loads(response.read())

    def test_health_identifies_local_checkpoint(self):
        status, body = self.request("/health")
        self.assertEqual(status, 200)
        self.assertEqual(
            body,
            {"status": "ok", "engine": "laya", "checkpoint": "laya-mlx", "modelPath": "/models/laya-mlx"},
        )

    def test_valid_system_one_request_returns_typed_answer(self):
        status, body = self.request(
            "/v1/systemone",
            {
                "model": "laya-typed-decisions",
                "state": {"incident": "deployment failed"},
                "questions": {
                    "action": {
                        "type": "choice",
                        "instructions": "What should happen next?",
                        "criteria": {"investigate": "inspect logs", "finish": "finish"},
                    }
                },
            },
        )
        self.assertEqual(status, 200)
        self.assertEqual(body["model"], "laya-typed-decisions")
        self.assertEqual(body["answers"]["action"]["choice"], "investigate")
        self.assertEqual(body["answers"]["action"]["probabilities"], {"investigate": 0.9, "finish": 0.1})
        self.assertGreaterEqual(body["duration_ms"], 0)

    def test_invalid_questions_return_machine_readable_400(self):
        status, body = self.request("/v1/systemone", {"state": "hello", "questions": {}})
        self.assertEqual(status, 400)
        self.assertEqual(body["error"], "invalid_request")
        self.assertEqual(body["message"], "questions must be a non-empty object")

    def test_concurrent_requests_serialize_shared_agent_inference(self):
        class ConcurrencyAgent:
            def __init__(self):
                self.active = 0
                self.overlap = False
                self.lock = threading.Lock()

            def predict(self, state, questions):
                with self.lock:
                    self.active += 1
                    self.overlap = self.overlap or self.active > 1
                import time

                time.sleep(0.03)
                with self.lock:
                    self.active -= 1
                return {"answers": {"route": {"choice": state, "probabilities": {state: 1.0}}}}

        agent = ConcurrencyAgent()
        server = ThreadingHTTPServer(("127.0.0.1", 0), MODULE.create_handler(agent, Path("/models/concurrent")))
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        barrier = threading.Barrier(3)
        results = []

        def send(value):
            barrier.wait()
            payload = json.dumps({"state": value, "questions": {"route": {"type": "choice", "criteria": [value, "other"]}}}).encode()
            request = urllib.request.Request(
                f"http://127.0.0.1:{server.server_port}/v1/systemone",
                data=payload,
                headers={"content-type": "application/json"},
            )
            results.append(json.loads(urllib.request.urlopen(request).read()))

        workers = [threading.Thread(target=send, args=(value,)) for value in ("first", "second")]
        for worker in workers:
            worker.start()
        barrier.wait()
        for worker in workers:
            worker.join()
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)

        self.assertFalse(agent.overlap)
        self.assertEqual({result["answers"]["route"]["choice"] for result in results}, {"first", "second"})


if __name__ == "__main__":
    unittest.main()
