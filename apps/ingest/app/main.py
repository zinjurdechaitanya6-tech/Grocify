import base64
import os
import re
import subprocess
import tempfile
from pathlib import Path
from typing import Optional
from fastapi import FastAPI, Query
from pydantic import BaseModel

app = FastAPI(title="Grocify Ingest Service", version="0.2.0")

# Minimal deterministic catalog stub; real provider integrations sit behind this interface.
BARCODE_CATALOG = {
    "012345678905": {
        "name": "Whole milk",
        "category": "Dairy",
        "unit": "carton",
        "emoji": "🥛",
    },
    "0049000042566": {
        "name": "Rolled oats",
        "category": "Pantry",
        "unit": "bag",
        "emoji": "🌾",
    },
    "0038000138416": {
        "name": "Sourdough bread",
        "category": "Bakery",
        "unit": "loaf",
        "emoji": "🍞",
    },
    "0070470003009": {
        "name": "Greek yogurt",
        "category": "Dairy",
        "unit": "carton",
        "emoji": "🥛",
    },
}


class ReceiptOcrRequest(BaseModel):
    filename: Optional[str] = None
    contentType: Optional[str] = None
    imageBase64: Optional[str] = None
    rawText: Optional[str] = None


KNOWN_RECEIPT_UNITS = {
    "piece", "pieces", "pc", "pcs",
    "carton", "cartons",
    "bag", "bags",
    "loaf", "loaves",
    "pack", "packs",
    "bottle", "bottles",
    "block", "blocks",
    "g", "gram", "grams",
    "kg", "kilogram", "kilograms",
    "ml", "milliliter", "milliliters",
    "l", "liter", "liters",
    "oz", "ounce", "ounces",
    "lb", "lbs", "pound", "pounds",
    "bunch", "bunches",
    "jar", "jars",
    "can", "cans",
    "box", "boxes",
}


CURRENCY_SYMBOL_MAP = {
    "₹": "INR",
    "rs.": "INR",
    "rs": "INR",
    "inr": "INR",
    "$": "USD",
    "usd": "USD",
    "€": "EUR",
    "eur": "EUR",
    "£": "GBP",
    "gbp": "GBP",
}


def parse_receipt_lines(text: str) -> list[dict]:
    lines: list[dict] = []
    for raw in text.splitlines():
        cleaned = raw.strip()
        if not cleaned:
            continue

        working = cleaned
        price_cents: Optional[int] = None
        currency: Optional[str] = None
        price_match = re.search(
            r"(?:\s+[-@]\s*|\s+)(?:(₹|rs\.?|inr|\$|usd|€|eur|£|gbp)\s*(\d+(?:\.\d{1,2})?)|(\d+\.\d{2}))\s*$",
            working,
            re.IGNORECASE,
        )
        if price_match:
            symbol = price_match.group(1)
            price_str = price_match.group(2) or price_match.group(3)
            if price_str is not None:
                price_cents = round(float(price_str) * 100)
                if symbol:
                    currency = CURRENCY_SYMBOL_MAP.get(symbol.lower())
                working = working[: price_match.start()].strip()

        qty_match = re.match(r"^(\d+(?:\.\d+)?)\s*(?:x\s+)?(.+)$", working, re.IGNORECASE)
        qty = float(qty_match.group(1)) if qty_match else 1.0
        rest = (qty_match.group(2) if qty_match else working).strip()
        if qty <= 0:
            qty = 1.0

        unit = "PIECE"
        if qty_match and " " in rest:
            first_word, after_unit = rest.split(None, 1)
            if first_word.lower() in KNOWN_RECEIPT_UNITS and after_unit.strip():
                unit = first_word
                rest = after_unit.strip()

        lines.append(
            {
                "rawLabel": cleaned,
                "parsedName": rest or cleaned,
                "quantity": qty,
                "unit": unit,
                "priceCents": price_cents,
                "currency": currency,
            }
        )
    return lines


@app.get("/health")
def health() -> dict[str, str]:
    """Minimal health check for the optional ingestion service."""
    return {"status": "ok", "service": "grocify-ingest"}


@app.get("/barcode/lookup")
def barcode_lookup(code: str = Query(..., min_length=1)) -> dict:
    normalized = code.strip()
    hit = BARCODE_CATALOG.get(normalized)
    if not hit:
        return {"found": False, "code": normalized}
    return {"found": True, "code": normalized, **hit}


def run_image_ocr(raw_bytes: bytes, content_type: Optional[str]) -> str:
    ext = {
        "image/png": ".png",
        "image/jpeg": ".jpg",
        "image/webp": ".webp",
    }.get(content_type or "", ".png")

    vision_bin = Path(__file__).resolve().parent / "ocr_vision"
    with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tmp:
        tmp.write(raw_bytes)
        tmp_path = tmp.name

    try:
        if vision_bin.exists():
            proc = subprocess.run(
                [str(vision_bin), tmp_path],
                capture_output=True,
                text=True,
                timeout=30,
            )
            if proc.returncode == 0 and proc.stdout.strip():
                return proc.stdout.strip()
        # Fallback to tesseract CLI if installed (e.g., on Linux/Docker)
        proc = subprocess.run(
            ["tesseract", tmp_path, "stdout"],
            capture_output=True,
            text=True,
            timeout=10,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            return proc.stdout.strip()
    except Exception:
        pass
    finally:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass
    return ""


@app.post("/ocr/receipt")
def ocr_receipt(payload: ReceiptOcrRequest) -> dict:
    extracted_text = (payload.rawText or "").strip()

    if not extracted_text and payload.imageBase64:
        try:
            raw_bytes = base64.b64decode(payload.imageBase64, validate=True)
            if payload.contentType == "text/plain":
                extracted_text = raw_bytes.decode("utf-8", errors="ignore").strip()
            else:
                extracted_text = run_image_ocr(raw_bytes, payload.contentType)
        except Exception:
            extracted_text = ""

    lines = parse_receipt_lines(extracted_text) if extracted_text else []
    return {
        "status": "ok",
        "rawText": extracted_text,
        "lines": lines,
    }
