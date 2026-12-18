"""Minimal health stub for khata-voice until Person A deploys the full voice service."""

from typing import Any, Dict

from shared import http


def lambda_handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    """Validate x-demo-key and answer /voice/health."""
    auth_err = http.require_demo_key(event)
    if auth_err is not None:
        return auth_err

    method, path = http.get_method_and_path(event)
    if method == "GET" and path == "/voice/health":
        return http.ok({"service": "khata-voice"})
    return http.err(404, f"Not found: {method} {path}")
