#!/usr/bin/env sh
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
INGEST_DIR="$(dirname "$SCRIPT_DIR")"

if [ ! -d "$INGEST_DIR/.venv" ]; then
  python3 -m venv "$INGEST_DIR/.venv"
fi

"$INGEST_DIR/.venv/bin/pip" install -r "$INGEST_DIR/requirements.txt"

if [ "$(uname -s)" = "Darwin" ]; then
  mkdir -p /tmp/swift-module-cache
  swiftc -O -module-cache-path /tmp/swift-module-cache \
    "$INGEST_DIR/app/ocr_vision.swift" \
    -o "$INGEST_DIR/app/ocr_vision"
  echo "Built macOS Vision OCR helper at $INGEST_DIR/app/ocr_vision"
else
  if command -v tesseract >/dev/null 2>&1; then
    echo "Using system Tesseract OCR: $(command -v tesseract)"
  else
    echo "Warning: tesseract not found. Install tesseract-ocr (e.g. apt-get install tesseract-ocr) or run via Docker." >&2
  fi
fi
