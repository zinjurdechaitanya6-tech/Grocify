# Grocify Ingest Service (`apps/ingest`)

Optional FastAPI service providing barcode catalog lookup (`GET /barcode/lookup`) and receipt image-to-text OCR (`POST /ocr/receipt`). The core NestJS API (`apps/api`) degrades gracefully to manual entry if this service is not running.

## OCR Engines
- **macOS (local dev):** Compiles `app/ocr_vision.swift` (Apple Vision `VNRecognizeTextRequest`).
- **Linux / Docker:** Uses `tesseract-ocr` (`tesseract <file> stdout`).

## Local Setup

```bash
sh apps/ingest/scripts/setup.sh
apps/ingest/.venv/bin/uvicorn app.main:app --app-dir apps/ingest --port 8000
```

## Container Setup (Linux + Tesseract)

From the repository root:

```bash
docker compose --env-file infra/.env -f infra/docker-compose.yml --profile ingest up -d --build ingest
```

Health check:
```bash
curl http://localhost:8000/health
```
