"""HTTP request/response and Cognito/demo-key auth helpers for Khata Munshi."""

import base64
import hmac
import json
import os
from decimal import Decimal
from typing import Any, Dict, Optional, Tuple

OPEN_HEALTH_PATHS = {"/health", "/voice/health"}


def _default(obj: Any) -> Any:
    if isinstance(obj, Decimal):
        return int(obj) if obj == obj.to_integral_value() else float(obj)
    raise TypeError(f"Object of type {type(obj).__name__} is not JSON serializable")


def resp(body: Any, status: int = 200) -> Dict[str, Any]:
    """Return an API Gateway HTTP API JSON response (CORS is handled by API Gateway)."""
    return {
        "statusCode": status,
        "headers": {"content-type": "application/json"},
        "body": json.dumps(body, default=_default, ensure_ascii=False),
    }


def err(msg: str, status: int = 400) -> Dict[str, Any]:
    """Return a JSON error response."""
    return resp({"error": msg}, status)


def get_header(event: Dict[str, Any], name: str) -> Optional[str]:
    """Case-insensitive header lookup."""
    headers = event.get("headers") or {}
    target = name.lower()
    for k, v in headers.items():
        if k.lower() == target:
            return v
    return None


def _http_method(event: Dict[str, Any]) -> str:
    http_ctx = (event.get("requestContext") or {}).get("http") or {}
    return (http_ctx.get("method") or event.get("httpMethod") or "GET").upper()


def _normalized_path(event: Dict[str, Any]) -> str:
    raw = event.get("rawPath") or event.get("path") or "/"
    return raw.rstrip("/") if len(raw) > 1 else raw


def is_options(event: Dict[str, Any]) -> bool:
    """Return True if this is a CORS preflight OPTIONS request."""
    return isinstance(event, dict) and _http_method(event) == "OPTIONS"


def identity(event: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Resolve caller identity from Cognito JWT claims first, then temporary DEMO_KEY."""
    claims = (
        ((event.get("requestContext") or {}).get("authorizer") or {})
        .get("jwt", {})
        .get("claims")
        or {}
    )
    if claims.get("sub"):
        return {
            "shop_id": claims["sub"],
            "user": {
                "sub": claims["sub"],
                "email": claims.get("email", ""),
                "name": claims.get("name", ""),
            },
        }

    demo_key = os.environ.get("DEMO_KEY", "")
    provided = get_header(event, "x-demo-key") or ""
    if demo_key and hmac.compare_digest(provided, demo_key):
        return {
            "shop_id": "demo",
            "user": {"sub": "demo", "email": "", "name": "Demo"},
        }
    return None


def authorized(event: Dict[str, Any]) -> bool:
    """Allow CORS preflight & open health checks; otherwise validate caller and bind shop_id."""
    if is_options(event) or _normalized_path(event) in OPEN_HEALTH_PATHS:
        return True
    who = identity(event)
    if not who:
        return False
    from shared import db

    db.set_shop(who["shop_id"])
    return True


def parse(event: Dict[str, Any]) -> Tuple[str, str, Dict[str, str], Dict[str, Any]]:
    """Extract (method, path, query_params, json_body_dict). Raises ValueError on bad JSON."""
    method = _http_method(event)
    path = _normalized_path(event)
    query = event.get("queryStringParameters") or {}

    raw_body = event.get("body") or ""
    if event.get("isBase64Encoded") and raw_body:
        raw_body = base64.b64decode(raw_body).decode("utf-8")

    if not raw_body:
        data: Dict[str, Any] = {}
    else:
        parsed = json.loads(raw_body)
        if not isinstance(parsed, dict):
            raise ValueError("JSON body must be an object")
        data = parsed
    return method, path, query, data


# Backwards-compatible aliases
ok = resp
json_response = lambda status, body: resp(body, status)  # noqa: E731
