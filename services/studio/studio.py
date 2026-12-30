"""
Estudio de fotos de Horma: quita el fondo con ISNet y compone el zapato
centrado sobre un fondo de estudio con sombra suave.

Diseño: el zapato nunca se redibuja ni se "inventa"; solo se recorta y se coloca.
"""
from __future__ import annotations

import io
import os

import cv2
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageFilter, ImageOps

MODEL_PATH = os.environ.get("STUDIO_MODEL", "/app/models/isnet-general-use.onnx")
SIZE = 1024        # resolución nativa del modelo
OUT = 1080         # lado de la imagen final
FILL = 0.80        # cuánto del lienzo ocupa el zapato
BG_CENTER = (255, 255, 255)
BG_EDGE = (237, 240, 245)  # mismo tono "metal" de la app

_session: ort.InferenceSession | None = None


def session() -> ort.InferenceSession:
    global _session
    if _session is None:
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = int(os.environ.get("OMP_NUM_THREADS", "2"))
        opts.enable_cpu_mem_arena = False
        _session = ort.InferenceSession(MODEL_PATH, opts, providers=["CPUExecutionProvider"])
    return _session


def load_image(data: bytes) -> Image.Image:
    img = Image.open(io.BytesIO(data))
    img = ImageOps.exif_transpose(img)  # respeta la orientación de la cámara
    return img.convert("RGB")


def predict_mask(img: Image.Image) -> np.ndarray:
    """Máscara 0–1 del objeto principal, al tamaño de la imagen original."""
    x = np.asarray(img.resize((SIZE, SIZE), Image.BILINEAR), dtype=np.float32) / 255.0 - 0.5
    x = x.transpose(2, 0, 1)[None]
    s = session()
    raw = s.run(None, {s.get_inputs()[0].name: x})[0][0, 0]
    raw = (raw - raw.min()) / (raw.max() - raw.min() + 1e-8)
    return cv2.resize(raw, img.size, interpolation=cv2.INTER_LINEAR)


def clean_mask(m: np.ndarray) -> np.ndarray:
    """Endurece bordes (quita fantasmas) y conserva solo la pieza principal."""
    a = np.clip((m - 0.3) / 0.4, 0, 1)
    hard = (a > 0.5).astype(np.uint8)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(hard, connectivity=4)
    if n <= 1:
        raise ValueError("No se detectó el zapato en la foto")
    best = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    keep = (labels == best).astype(np.uint8)
    keep = cv2.dilate(keep, np.ones((7, 7), np.uint8))  # conserva el borde suave
    a = a * keep
    # Rellena huecos pequeños dentro del zapato (brillos que el modelo confunde con fondo)
    filled = cv2.morphologyEx((a > 0.5).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    a = np.maximum(a, filled.astype(np.float32) * (a > 0.05))
    return a


def decontaminate(img: Image.Image, alpha: np.ndarray) -> Image.Image:
    """Quita el color del fondo que queda pegado en los bordes (halo rosado, verde, etc.).

    En la franja del borde, cada píxel toma el color del zapato más cercano en vez del de la foto.
    """
    src = np.asarray(img)
    edge = ((alpha > 0.01) & (alpha < 0.97)).astype(np.uint8)
    edge = cv2.dilate(edge, np.ones((5, 5), np.uint8)).astype(bool)
    if not edge.any():
        return img
    rgb = src.astype(np.float32)
    solid = ((alpha > 0.9) * alpha).astype(np.float32)
    fg = rgb.copy()
    for r in (31, 9, 3):  # de grueso a fino: cada pasada afina el color estimado
        num = cv2.blur(rgb * solid[..., None], (r, r))
        den = cv2.blur(solid, (r, r))[..., None]
        fg = np.where(den > 1e-3, num / np.maximum(den, 1e-4), fg)
    out = np.where(edge[..., None], fg, rgb)
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))


def background() -> Image.Image:
    yy, xx = np.mgrid[0:OUT, 0:OUT].astype(np.float32)
    d = np.sqrt((xx - OUT / 2) ** 2 + (yy - OUT * 0.42) ** 2) / (OUT * 0.75)
    d = np.clip(d, 0, 1)[..., None]
    c0 = np.array(BG_CENTER, np.float32)
    c1 = np.array(BG_EDGE, np.float32)
    return Image.fromarray((c0 * (1 - d) + c1 * d).astype(np.uint8), "RGB")


def compose(img: Image.Image, alpha: np.ndarray) -> Image.Image:
    ys, xs = np.where(alpha > 0.5)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    rgba = img.convert("RGBA")
    rgba.putalpha(Image.fromarray((alpha * 255).astype(np.uint8)))
    cut = rgba.crop((x0, y0, x1, y1))

    scale = min(OUT * FILL / cut.width, OUT * FILL / cut.height)
    w, h = max(1, round(cut.width * scale)), max(1, round(cut.height * scale))
    cut = cut.resize((w, h), Image.LANCZOS)
    dx, dy = (OUT - w) // 2, round((OUT - h) / 2 - OUT * 0.02)

    out = background()
    # Sombra de contacto: elipse difuminada bajo la base del zapato
    shadow = Image.new("L", (OUT, OUT), 0)
    sh = np.zeros((OUT, OUT), np.uint8)
    cv2.ellipse(sh, (OUT // 2, dy + h - 4), (int(w * 0.46), max(6, int(w * 0.045))), 0, 0, 360, 70, -1)
    shadow = Image.fromarray(sh).filter(ImageFilter.GaussianBlur(radius=max(8, w // 28)))
    out.paste((18, 19, 22), (0, 0), shadow)
    out.paste(cut, (dx, dy), cut)
    return out


def process(data: bytes) -> bytes:
    """Bytes de la foto original → bytes WebP de la foto de estudio."""
    img = load_image(data)
    if max(img.size) > 2048:
        img.thumbnail((2048, 2048), Image.LANCZOS)
    alpha = clean_mask(predict_mask(img))
    out = compose(decontaminate(img, alpha), alpha)
    buf = io.BytesIO()
    out.save(buf, "WEBP", quality=88, method=4)
    return buf.getvalue()


def fill_inner_holes(img: Image.Image, alpha: np.ndarray, min_delta: float = 14.0) -> np.ndarray:
    """Rellena los huecos encerrados por el zapato que NO son fondo (ej. la plantilla clara
    que el modelo confunde con fondo). Los huecos del color del fondo (entre tiras de una
    sandalia) se quedan transparentes."""
    solid = (alpha > 0.5).astype(np.uint8)
    holes = (1 - solid).astype(np.uint8)
    n, labels = cv2.connectedComponents(holes, connectivity=4)
    if n <= 1:
        return alpha
    lab = cv2.cvtColor(np.asarray(img.convert("RGB")), cv2.COLOR_RGB2LAB).astype(np.float32)
    h, w = solid.shape
    border = np.zeros_like(solid, bool)
    border[:4, :] = border[-4:, :] = True
    border[:, :4] = border[:, -4:] = True
    bg_color = np.median(lab[border & (solid == 0)], axis=0)
    touching = set(np.unique(labels[border]).tolist())
    out = alpha.copy()
    for k in range(1, n):
        if k in touching:
            continue  # es el fondo de afuera
        region = labels == k
        if region.sum() < 30:
            out[region] = 1.0
            continue
        delta = float(np.linalg.norm(np.median(lab[region], axis=0) - bg_color))
        if delta >= min_delta:
            out[region] = 1.0
    return out


def cutout(data: bytes, max_side: int = 1100) -> bytes:
    """Bytes de la portada → WebP con transparencia, solo el zapato y recortado a su tamaño.
    El catálogo lo pone encima de la placa de color de la marca, sin teñirlo."""
    img = load_image(data)
    if max(img.size) > 2048:
        img.thumbnail((2048, 2048), Image.LANCZOS)
    alpha = fill_inner_holes(img, clean_mask(predict_mask(img)))
    ys, xs = np.where(alpha > 0.5)
    if len(xs) == 0:
        raise ValueError("no se encontró el zapato en la foto")
    pad = int(max(img.size) * 0.01)
    x0, x1 = max(0, xs.min() - pad), min(img.width, xs.max() + 1 + pad)
    y0, y1 = max(0, ys.min() - pad), min(img.height, ys.max() + 1 + pad)
    rgba = decontaminate(img, alpha).convert("RGBA")
    rgba.putalpha(Image.fromarray((alpha * 255).astype(np.uint8)))
    cut = rgba.crop((x0, y0, x1, y1))
    cut.thumbnail((max_side, max_side), Image.LANCZOS)
    buf = io.BytesIO()
    cut.save(buf, "WEBP", quality=90, alpha_quality=95, method=4)
    return buf.getvalue()
