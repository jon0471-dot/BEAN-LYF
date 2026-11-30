"""Authenticated, loopback-only JSON RPC boundary for future desktop clients."""
from __future__ import annotations

import hmac
import json
import secrets
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable


class APIError(RuntimeError):
    pass


class LocalRPCServer:
    def __init__(self, methods: dict[str, Callable[[dict[str, Any]], Any]], host: str = "127.0.0.1",
                 port: int = 0, token: str | None = None, max_body_bytes: int = 1_048_576):
        if host != "127.0.0.1":
            raise ValueError("RPC server may bind only to 127.0.0.1")
        if not 0 <= port <= 65535 or max_body_bytes <= 0:
            raise ValueError("invalid port or body limit")
        self.host = host
        self.port = port
        self.token = token or secrets.token_urlsafe(32)
        self.max_body_bytes = max_body_bytes
        self.methods = dict(methods)
        if any(not key or not callable(value) for key, value in self.methods.items()):
            raise ValueError("RPC methods must have names and callable handlers")
        self._server: ThreadingHTTPServer | None = None
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._server is not None:
            raise APIError("RPC server already started")
        owner = self

        class Handler(BaseHTTPRequestHandler):
            server_version = "BEAN-LYF-AI/0.1"
            sys_version = ""

            def log_message(self, format: str, *args: Any) -> None:
                # Do not log prompts, headers, or user payloads.
                return

            def _respond(self, status: int, payload: dict[str, Any]) -> None:
                body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
                self.send_response(status)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(body)

            def do_GET(self) -> None:
                if self.path == "/health":
                    self._respond(200, {"status": "alive", "model_inference": "not_implied"})
                else:
                    self._respond(404, {"error": "not_found"})

            def do_POST(self) -> None:
                if self.path != "/rpc":
                    self._respond(404, {"error": "not_found"})
                    return
                supplied = self.headers.get("Authorization", "")
                expected = "Bearer " + owner.token
                if not hmac.compare_digest(supplied, expected):
                    self._respond(401, {"error": "unauthorized"})
                    return
                length_header = self.headers.get("Content-Length", "")
                try:
                    length = int(length_header)
                except ValueError:
                    self._respond(411, {"error": "content_length_required"})
                    return
                if length < 1 or length > owner.max_body_bytes:
                    self._respond(413, {"error": "request_size_limit"})
                    return
                try:
                    request = json.loads(self.rfile.read(length))
                except (UnicodeError, json.JSONDecodeError):
                    self._respond(400, {"error": "invalid_json"})
                    return
                if not isinstance(request, dict) or set(request) - {"id", "method", "params"}:
                    self._respond(400, {"error": "invalid_rpc_request"})
                    return
                method = request.get("method")
                params = request.get("params", {})
                if not isinstance(method, str) or not isinstance(params, dict):
                    self._respond(400, {"error": "invalid_rpc_request"})
                    return
                function = owner.methods.get(method)
                if function is None:
                    self._respond(404, {"id": request.get("id"), "error": "method_not_found"})
                    return
                try:
                    result = function(params)
                    encoded = json.dumps(result, ensure_ascii=False, allow_nan=False).encode("utf-8")
                    if len(encoded) > owner.max_body_bytes:
                        raise ValueError("RPC response exceeds configured limit")
                    self._respond(200, {"id": request.get("id"), "result": result})
                except Exception as exc:
                    # Error details are bounded; handlers should avoid secrets in exception text.
                    self._respond(500, {"id": request.get("id"), "error": "method_failed"})

        self._server = ThreadingHTTPServer((self.host, self.port), Handler)
        self._server.daemon_threads = True
        self.port = int(self._server.server_address[1])
        self._thread = threading.Thread(
            target=lambda: self._server.serve_forever(poll_interval=0.05),
            name="bean-ai-rpc", daemon=True,
        )
        self._thread.start()

    def stop(self) -> None:
        if self._server is None:
            return
        self._server.shutdown()
        self._server.server_close()
        if self._thread:
            self._thread.join(timeout=3)
        self._server = None
        self._thread = None

    @property
    def address(self) -> str:
        return f"http://{self.host}:{self.port}"

    def __enter__(self) -> "LocalRPCServer":
        self.start()
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        self.stop()
