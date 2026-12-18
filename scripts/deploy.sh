#!/usr/bin/env bash
set -euo pipefail

TARGET="${1:-}"
if [[ "$TARGET" != "data" && "$TARGET" != "voice" ]]; then
  echo "Usage: ./scripts/deploy.sh <data|voice>"
  exit 1
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

REGION="${AWS_REGION:-ap-south-1}"
FUNC_NAME="khata-${TARGET}"
ZIP_REL="build/${TARGET}.zip"

mkdir -p build

PY_BIN="python"
if ! command -v "$PY_BIN" >/dev/null 2>&1; then
  PY_BIN="python3"
fi

"$PY_BIN" - "$TARGET" "$ZIP_REL" <<'PY'
import os
import sys
import zipfile

target = sys.argv[1]
zip_path = sys.argv[2]

def add_tree(zf, src_dir, arc_prefix):
    for root, dirs, files in os.walk(src_dir):
        dirs[:] = [d for d in dirs if d != "__pycache__"]
        for fname in files:
            if fname.endswith((".pyc", ".pyo")):
                continue
            full = os.path.join(root, fname)
            rel = os.path.relpath(full, src_dir)
            arc = os.path.join(arc_prefix, rel) if arc_prefix else rel
            zf.write(full, arc.replace("\\", "/"))

with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
    add_tree(zf, os.path.join("backend", target), "")
    add_tree(zf, os.path.join("backend", "shared"), "shared")

print(f"Built {zip_path}")
PY

echo "Deploying ${FUNC_NAME} to ${REGION}..."
aws lambda update-function-code \
  --function-name "$FUNC_NAME" \
  --zip-file "fileb://${ZIP_REL}" \
  --region "$REGION"

echo "Deployed ${FUNC_NAME} successfully."
