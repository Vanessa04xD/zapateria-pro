"""
Foto de catálogo con IA (Gemini en Vertex AI).

- generate(): crea una foto de catálogo a partir de la foto real (y del recorte de estudio como guía).
- check():    revisa si la foto generada sigue siendo el mismo producto (orientativo; la persona decide).

La autenticación usa la cuenta de servicio de Cloud Run: no hay llaves en el código ni en variables.
Variables opcionales:
  GEMINI_IMAGE_MODELS   modelos de imagen a probar en orden (separados por coma)
  GEMINI_CHECK_MODELS   modelos para la revisión, en orden (si uno ya no existe se usa el siguiente)
  VERTEX_LOCATION       región de Vertex AI (por defecto "global")
"""
from __future__ import annotations

import base64
import io
import json
import os

import google.auth
import google.auth.transport.requests
import httpx
from PIL import Image

IMAGE_MODELS = [m.strip() for m in os.environ.get(
    "GEMINI_IMAGE_MODELS", "gemini-3.1-flash-image,gemini-3.1-flash-image-preview,gemini-2.5-flash-image").split(",") if m.strip()]
CHECK_MODELS = [m.strip() for m in os.environ.get(
    "GEMINI_CHECK_MODELS", "gemini-3.6-flash,gemini-3.1-flash,gemini-3-flash,gemini-2.5-flash").split(",") if m.strip()]
LOCATION = os.environ.get("VERTEX_LOCATION", "global")

_creds = None
_project = None


def _token() -> str:
    global _creds, _project
    if _creds is None:
        _creds, _project = google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
        _project = os.environ.get("GOOGLE_CLOUD_PROJECT") or _project
    if not _creds.valid:
        _creds.refresh(google.auth.transport.requests.Request())
    return _creds.token


def _endpoint(model: str) -> str:
    host = "aiplatform.googleapis.com" if LOCATION == "global" else f"{LOCATION}-aiplatform.googleapis.com"
    return f"https://{host}/v1/projects/{_project}/locations/{LOCATION}/publishers/google/models/{model}:generateContent"


def _jpeg(data: bytes, max_side: int = 1280) -> str:
    img = Image.open(io.BytesIO(data)).convert("RGB")
    img.thumbnail((max_side, max_side))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=90)
    return base64.b64encode(buf.getvalue()).decode()


def _call(model: str, body: dict) -> dict:
    tok = _token()
    r = httpx.post(_endpoint(model), json=body, headers={"Authorization": f"Bearer {tok}"}, timeout=120)
    if r.status_code >= 400:
        raise RuntimeError(f"{model}: {r.status_code} {r.text[:400]}")
    return r.json()


# ---------------------------------------------------------------- Instrucciones por categoría

STYLE = (
    "Seamless studio background in a very soft cool light gray (#EDF0F5) fading to white, soft diffused "
    "light from above-left, a realistic soft contact shadow under the product, square 1:1 composition, "
    "product centered and filling about 80% of the frame. Photorealistic e-commerce catalog photo. "
    "No text, no watermark, no props, no hands, no people."
)

CATEGORY_HINTS = {
    "shoe": ("Show a single shoe in the classic e-commerce hero angle: outer side of the shoe, three-quarter view "
             "slightly from the front, toe pointing to the right, camera slightly above the sole line, the whole shoe visible."),
    "clothing": "Show the garment from the front on an invisible mannequin, wrinkles smoothed but fabric texture intact.",
    "beauty": "Show the product upright and from the front, label facing the camera and perfectly legible.",
    "other": "Show the product from its most recognizable angle.",
}


def _kind(category: str | None) -> str:
    c = (category or "").lower()
    if any(w in c for w in ("zapat", "sandal", "tenis", "bota", "tacón", "tacon", "mocas", "flat", "botín", "botin", "pantufla", "chancla")):
        return "shoe"
    if any(w in c for w in ("blusa", "camisa", "vestido", "pantal", "falda", "ropa", "short", "suéter", "sueter", "chaqueta")):
        return "clothing"
    if any(w in c for w in ("maquill", "labial", "crema", "perfume", "cosmét", "cosmet", "base", "rimel")):
        return "beauty"
    return "shoe"  # Horma empieza con zapatos


def generation_prompt(category: str | None, color: str | None, attempt: int) -> str:
    kind = _kind(category)
    color_txt = f" Its real color is {color}; render it as a clean, true {color} with no tints." if color else ""
    retry = (
        " Previous attempts changed the product; this time be extremely faithful to the references in shape, color and every detail."
        if attempt > 1 else ""
    )
    return (
        "Re-photograph the EXACT product shown in the reference images as a professional catalog photo. "
        "All reference images show the same product from different angles: combine them to get every detail right. "
        "Do NOT copy the angle of the phone photos; use the standard catalog angle described below, the same for every product "
        "of the store so the whole catalog looks consistent. Where a part of the product is not visible in any reference, "
        "keep it simple and consistent with the visible parts; never invent logos, prints or decorations. "
        "The phone photos have amateur lighting and color casts from the room (pink, yellow or green tints, reflections "
        "of nearby objects): remove those casts and show the product's true material color under neutral studio light. "
        "Keep the product identical: same shape and proportions, same materials and finish, same texture, "
        "same stitching, straps, buckles, soles, logos and any printed text. Do not add, remove or redesign any detail."
        f"{color_txt} Remove hands, people and every object that is not the product. "
        f"{CATEGORY_HINTS[kind]} {STYLE}{retry}"
    )


# ---------------------------------------------------------------- Generar

MAX_EXTRA_ANGLES = 4  # fotos extra del mismo producto (otros ángulos) que se mandan como referencia


def generate(original: bytes, cutout: bytes | None, category: str | None, color: str | None, attempt: int,
             extra: list[bytes] | None = None) -> bytes:
    # El recorte automático NO se manda: la IA copiaba sus defectos (tinte del fondo, bordes comidos).
    refs = [original] + (extra or [])[:MAX_EXTRA_ANGLES]
    errors = []
    for model in IMAGE_MODELS:
        # Gemini 2.5 Flash Image acepta hasta 3 imágenes; los modelos 3.x hasta 14
        use = refs[:3] if model.startswith("gemini-2.5") else refs
        parts = [{"inlineData": {"mimeType": "image/jpeg", "data": _jpeg(r, 1024)}} for r in use]
        parts.append({"text": generation_prompt(category, color, attempt)})
        body = {
            "contents": [{"role": "user", "parts": parts}],
            "generationConfig": {"responseModalities": ["TEXT", "IMAGE"], "imageConfig": {"aspectRatio": "1:1"}},
        }
        try:
            res = _call(model, body)
        except RuntimeError as e:
            errors.append(str(e))
            continue
        for cand in res.get("candidates", []):
            for p in cand.get("content", {}).get("parts", []):
                data = (p.get("inlineData") or p.get("inline_data") or {}).get("data")
                if data:
                    return _to_webp(base64.b64decode(data))
        errors.append(f"{model}: no devolvió imagen ({json.dumps(res)[:300]})")
    raise RuntimeError(" | ".join(errors)[:900])


def _to_webp(data: bytes) -> bytes:
    img = Image.open(io.BytesIO(data)).convert("RGB")
    if max(img.size) > 1080:
        img.thumbnail((1080, 1080), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, "WEBP", quality=90, method=5)
    return buf.getvalue()


# ---------------------------------------------------------------- Revisar

CHECK_PROMPT = (
    "Image A is a real phone photo of a product. Image B is an AI-generated catalog photo that should show "
    "the SAME physical product. Compare only the product (ignore background, lighting, hands and angle). "
    "Check shape, proportions, color, material/finish, straps, buckles, soles, stitching, logos and text. "
    'Answer ONLY with JSON: {"same_product": true|false, "score": 0-100, "differences": "<short list in Spanish, '
    'empty if none>"}. score = how confident you are that B is exactly the same product as A.'
)


def check(original: bytes, generated: bytes) -> dict:
    body = {
        "contents": [{"role": "user", "parts": [
            {"text": "Image A:"}, {"inlineData": {"mimeType": "image/jpeg", "data": _jpeg(original, 1024)}},
            {"text": "Image B:"}, {"inlineData": {"mimeType": "image/jpeg", "data": _jpeg(generated, 1024)}},
            {"text": CHECK_PROMPT},
        ]}],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0},
    }
    try:
        res, errors = None, []
        for model in CHECK_MODELS + IMAGE_MODELS:
            try:
                b = body if model in CHECK_MODELS else {
                    "contents": body["contents"], "generationConfig": {"responseModalities": ["TEXT"], "temperature": 0}}
                res = _call(model, b)
                break
            except RuntimeError as e:
                errors.append(str(e)[:120])
        if res is None:
            raise RuntimeError(" | ".join(errors))
        text = "".join(p.get("text", "") for p in res["candidates"][0]["content"]["parts"])
        text = text.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
        out = json.loads(text[text.find("{"): text.rfind("}") + 1])
        return {
            "same_product": bool(out.get("same_product")),
            "score": int(out.get("score", 0)),
            "differences": str(out.get("differences", ""))[:500],
        }
    except Exception as e:  # noqa: BLE001 — la revisión es orientativa; si falla, decide la persona
        return {"same_product": None, "score": None, "differences": "", "error": str(e)[:300]}
