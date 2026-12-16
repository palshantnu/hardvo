"""Private image-caption service for the HARDVO catalog API."""

from __future__ import annotations

import hmac
import os
from contextlib import asynccontextmanager
from io import BytesIO
from threading import Lock

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError
from starlette.concurrency import run_in_threadpool

MODEL_ID = os.getenv("HARDVO_VISION_MODEL", "Salesforce/blip-image-captioning-base")
VISION_TOKEN = os.getenv("HARDVO_VISION_TOKEN", "")
MAX_UPLOAD_BYTES = 8 * 1024 * 1024
ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp"}

_model_lock = Lock()
_processor = None
_model = None
_torch = None


def load_model() -> None:
    global _processor, _model, _torch
    if _model is not None:
        return
    with _model_lock:
        if _model is not None:
            return
        import torch
        from transformers import BlipForConditionalGeneration, BlipProcessor

        torch.set_num_threads(max(1, min(4, os.cpu_count() or 1)))
        processor = BlipProcessor.from_pretrained(MODEL_ID)
        model = BlipForConditionalGeneration.from_pretrained(MODEL_ID)
        model.to("cpu")
        model.eval()
        _torch = torch
        _processor = processor
        _model = model


def parse_crop(value: str | None) -> tuple[float, float, float, float] | None:
    """'x,y,w,h' as fractions (0..1) of the photo: the part the user boxed around one product."""
    if not value:
        return None
    try:
        x, y, w, h = (float(v) for v in value.split(","))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid crop") from exc
    x, y = min(max(x, 0.0), 1.0), min(max(y, 0.0), 1.0)
    w, h = min(max(w, 0.0), 1.0 - x), min(max(h, 0.0), 1.0 - y)
    if w < 0.03 or h < 0.03:
        return None
    return x, y, w, h


def caption_image(raw: bytes, crop: tuple[float, float, float, float] | None = None) -> str:
    try:
        image = Image.open(BytesIO(raw))
        # Phone photos are often stored sideways with an EXIF rotation; apply it so the crop box matches what the user saw.
        image = ImageOps.exif_transpose(image).convert("RGB")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise HTTPException(status_code=400, detail="Invalid image") from exc
    if crop:
        x, y, w, h = crop
        W, H = image.size
        box = (round(x * W), round(y * H), round((x + w) * W), round((y + h) * H))
        if box[2] - box[0] >= 8 and box[3] - box[1] >= 8:
            image = image.crop(box)

    inputs = _processor(images=image, text="a photo of", return_tensors="pt")
    with _torch.inference_mode():
        output = _model.generate(**inputs, max_new_tokens=32, num_beams=3)
    caption = _processor.decode(output[0], skip_special_tokens=True).strip()
    prefix = "a photo of"
    if caption.lower().startswith(prefix):
        caption = caption[len(prefix) :].strip(" ,.-")
    return caption[:120].strip()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Load/download once at startup so a user's first image request doesn't wait for model setup.
    await run_in_threadpool(load_model)
    yield


app = FastAPI(title="HARDVO Python Vision", lifespan=lifespan)


@app.get("/health")
async def health():
    return {"status": "ok", "model": MODEL_ID, "modelLoaded": _model is not None}


@app.post("/caption")
async def caption(
    image: UploadFile = File(...),
    crop: str | None = Form(default=None),
    authorization: str | None = Header(default=None),
):
    if not VISION_TOKEN:
        raise HTTPException(status_code=503, detail="Vision service is not configured")
    expected = f"Bearer {VISION_TOKEN}"
    if not authorization or not hmac.compare_digest(authorization, expected):
        raise HTTPException(status_code=401, detail="Unauthorized")
    if image.content_type not in ALLOWED_TYPES:
        raise HTTPException(status_code=415, detail="Use a JPG, PNG or WebP photo")

    raw = await image.read(MAX_UPLOAD_BYTES + 1)
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Image is larger than 8 MB")
    query = await run_in_threadpool(caption_image, raw, parse_crop(crop))
    if not query:
        raise HTTPException(status_code=422, detail="No product description found")
    return {"query": query}
