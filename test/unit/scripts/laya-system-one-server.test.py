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
        self.assertEqual(body, {"status": "ok", "engine": "laya", "modelPath": "/models/laya-mlx"})

    def test_valid_system_one_request_returns_typed_answer(self):
        status, body = self.request(
            "/v1/systemone",
            {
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
        self.assertEqual(body["answers"]["action"]["choice"], "investigate")
        self.assertEqual(body["answers"]["action"]["probabilities"], {"investigate": 0.9, "finish": 0.1})
        self.assertGreaterEqual(body["duration_ms"], 0)

    def test_invalid_questions_return_machine_readable_400(self):
        status, body = self.request("/v1/systemone", {"state": "hello", "questions": {}})
        self.assertEqual(status, 400)
        self.assertEqual(body["error"], "invalid_request")
        self.assertEqual(body["message"], "questions must be a non-empty object")


if __name__ == "__main__":
    unittest.main()
