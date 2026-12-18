"""HTTP request/response helpers for Khata Munshi Lambda functions."""

import base64
import hmac
import json
import os
from decimal import Decimal
from typing import Any, Dict, Optional, Tuple


class DecimalEncoder(json.JSONEncoder):
    """JSON encoder that converts DynamoDB Decimal values to int or float."""

    def default(self, obj: Any) -> Any:
        if isinstance(obj, Decimal):
            return int(obj) if obj == int(obj) else float(obj)
        return super().default(obj)


def json_response(status_code: int, body: Any) -> Dict[str, Any]:
    """Return an API Gateway HTTP API JSON response (CORS is set in API Gateway)."""
    return {
        "statusCode": status_code,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(body, cls=DecimalEncoder, ensure_ascii=False),
    }


def ok(body: Any) -> Dict[str, Any]:
    """Return HTTP 200 JSON response."""
    return json_response(200, body)


def err(status_code: int, message: str) -> Dict[str, Any]:
    """Return HTTP error JSON response."""
    return json_response(status_code, {"error": message})


def get_header(event: Dict[str, Any], name: str) -> Optional[str]:
    """Case-insensitive header lookup from an API Gateway event."""
    headers = event.get("headers") or {}
    target = name.lower()
    for key, value in headers.items():
        if key.lower() == target:
            return value
    return None


def require_demo_key(event: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Validate x-demo-key against DEMO_KEY; return 401 response or None."""
    expected = os.environ.get("DEMO_KEY", "")
    provided = get_header(event, "x-demo-key") or ""
    if not expected or not hmac.compare_digest(provided, expected):
        return err(401, "Unauthorized")
    return None


def get_method_and_path(event: Dict[str, Any]) -> Tuple[str, str]:
    """Extract HTTP method and raw path from HTTP API v2 or REST API v1 events."""
    http_ctx = (event.get("requestContext") or {}).get("http") or {}
    method = (http_ctx.get("method") or event.get("httpMethod") or "GET").upper()
    path = event.get("rawPath") or event.get("path") or "/"
    if len(path) > 1:
        path = path.rstrip("/")
    return method, path


def get_query(event: Dict[str, Any]) -> Dict[str, str]:
    """Return query string parameters as a dict."""
    return event.get("queryStringParameters") or {}


def parse_body(event: Dict[str, Any]) -> Dict[str, Any]:
    """Parse JSON body from an API Gateway event; raises ValueError on invalid JSON."""
    raw = event.get("body")
    if not raw:
        return {}
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode("utf-8")
    parsed = json.loads(raw)
    if not isinstance(parsed, dict):
        raise ValueError("JSON body must be an object")
    return parsed
