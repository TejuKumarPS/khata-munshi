"""Health stub for khata-voice compatible with the shared.http login interface."""

from typing import Any, Dict

from shared import http


def lambda_handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    """Allow open /voice/health; require auth on all other voice routes."""
    if not http.authorized(event):
        return http.err("unauthorized", 401)

    try:
        method, path, _, _ = http.parse(event)
        if method == "GET" and path == "/voice/health":
            return http.resp({"service": "khata-voice"})
        return http.err(f"not found: {method} {path}", 404)
    except ValueError as exc:
        return http.err(str(exc), 400)
