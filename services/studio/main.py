"""
API del estudio de fotos de Horma (Cloud Run).

- POST /photos/{photo_id}   procesa una foto (lo llama Supabase al subir una foto)
- POST /photos/{photo_id}/ai  genera una versión de catálogo con IA (a pedido; automático solo si AI_AUTO=1)
- POST /backup               respaldo semanal de cada tienda al bucket privado "backups"
- POST /pending              procesa fotos pendientes (lo llama un cron de Supabase cada 5 min)
- GET  /health

Variables de entorno (se configuran en Cloud Run, nunca en el código):
  SUPABASE_URL                 https://<proyecto>.supabase.co
  SUPABASE_SERVICE_ROLE_KEY    clave secreta de Supabase (sb_secret_… o la antigua service_role)
  STUDIO_TOKEN                 token compartido con Supabase (vault: studio_token)
"""
from __future__ import annotations

import hmac
import logging
import os
import uuid
from datetime import datetime, timezone

import httpx
from fastapi import FastAPI, Header, HTTPException

import ai
import backup
import studio

log = logging.getLogger("studio")
logging.basicConfig(level=logging.INFO)

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
TOKEN = os.environ.get("STUDIO_TOKEN", "")
BUCKET = "shoe-photos"
MAX_ATTEMPTS = 3
# Generar con IA al guardar la foto: apagado por defecto (la persona decide cuándo, con el botón "Generar con IA")
AI_AUTO = os.environ.get("AI_AUTO", "0") == "1"
AI_MAX_ATTEMPTS = 4  # intento automático + 3 reintentos manuales (igual que public.ai_max_attempts())

app = FastAPI(title="Horma Studio")


def check_auth(authorization: str | None) -> None:
    if not TOKEN:
        raise HTTPException(500, "STUDIO_TOKEN no configurado")
    given = (authorization or "").removeprefix("Bearer ").strip()
    if not hmac.compare_digest(given, TOKEN):
        raise HTTPException(401, "No autorizado")


def sb() -> httpx.Client:
    if not SUPABASE_URL or not SERVICE_KEY:
        raise HTTPException(500, "Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY")
    headers = {"apikey": SERVICE_KEY}
    # Las claves nuevas (sb_secret_…) van solo en "apikey"; las antiguas (JWT service_role) también como Bearer
    if not SERVICE_KEY.startswith("sb_secret_"):
        headers["Authorization"] = f"Bearer {SERVICE_KEY}"
    return httpx.Client(base_url=SUPABASE_URL, headers=headers, timeout=60)


def update_photo(c: httpx.Client, photo_id: str, patch: dict) -> None:
    r = c.patch(f"/rest/v1/variant_photos?id=eq.{photo_id}", json=patch, headers={"Prefer": "return=minimal"})
    r.raise_for_status()


def handle(c: httpx.Client, photo_id: str) -> dict:
    r = c.get(
        "/rest/v1/variant_photos",
        params={"id": f"eq.{photo_id}", "select": "id,store_id,variant_id,storage_path,original_path,studio_status,studio_attempts,ai_status,ai_attempts,is_primary"},
    )
    r.raise_for_status()
    rows = r.json()
    if not rows:
        return {"id": photo_id, "status": "missing"}
    row = rows[0]
    if row["studio_status"] == "done":
        return {"id": photo_id, "status": "done"}

    attempts = (row.get("studio_attempts") or 0) + 1
    update_photo(c, photo_id, {"studio_status": "processing", "studio_attempts": attempts, "studio_started_at": datetime.now(timezone.utc).isoformat()})
    source = row["original_path"] or row["storage_path"]
    try:
        dl = c.get(f"/storage/v1/object/{BUCKET}/{source}")
        dl.raise_for_status()
        result = studio.process(dl.content)

        new_path = f"{row['store_id']}/{row['variant_id']}/{uuid.uuid4()}.webp"
        up = c.post(
            f"/storage/v1/object/{BUCKET}/{new_path}",
            content=result,
            headers={"Content-Type": "image/webp", "Cache-Control": "max-age=31536000"},
        )
        up.raise_for_status()
        update_photo(c, photo_id, {
            "storage_path": new_path,
            "original_path": source,
            "studio_status": "done",
            "studio_error": None,
        })
        # Si antes había otra versión procesada (reproceso), se borra para no ocupar espacio
        if row["original_path"] and row["storage_path"] != row["original_path"]:
            c.request("DELETE", f"/storage/v1/object/{BUCKET}", json={"prefixes": [row["storage_path"]]})
        log.info("foto %s procesada", photo_id)
        # Solo la foto principal se genera sola (las demás, a pedido) para no gastar de más
        if AI_AUTO and row.get("is_primary") and (row.get("ai_attempts") or 0) == 0 and row.get("ai_status") in (None, "none"):
            update_photo(c, photo_id, {"ai_status": "generating", "ai_error": None})
            run_ai(c, photo_id)
        return {"id": photo_id, "status": "done"}
    except Exception as e:  # noqa: BLE001 — se registra y se reintenta luego
        status = "failed" if attempts >= MAX_ATTEMPTS else "pending"
        update_photo(c, photo_id, {"studio_status": status, "studio_error": str(e)[:500]})
        log.exception("error procesando %s", photo_id)
        return {"id": photo_id, "status": status, "error": str(e)[:200]}


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def download(c: httpx.Client, path: str) -> bytes:
    r = c.get(f"/storage/v1/object/{BUCKET}/{path}")
    r.raise_for_status()
    return r.content


def run_ai(c: httpx.Client, photo_id: str) -> dict:
    """Genera una versión de catálogo. La foto debe estar en estado 'generating'."""
    r = c.get("/rest/v1/variant_photos", params={
        "id": f"eq.{photo_id}",
        "select": "id,store_id,variant_id,storage_path,original_path,ai_status,ai_attempts,variant:variants(color_name,product:products(category))",
    })
    r.raise_for_status()
    rows = r.json()
    if not rows:
        return {"id": photo_id, "status": "missing"}
    row = rows[0]
    if row["ai_status"] != "generating":
        return {"id": photo_id, "status": row["ai_status"]}
    attempt = (row.get("ai_attempts") or 0) + 1
    if attempt > AI_MAX_ATTEMPTS:
        update_photo(c, photo_id, {"ai_status": "exhausted"})
        return {"id": photo_id, "status": "exhausted"}
    # El intento solo se cuenta si sale bien: un fallo técnico no le gasta intentos a la persona
    update_photo(c, photo_id, {"ai_started_at": now()})
    variant = row.get("variant") or {}
    category = (variant.get("product") or {}).get("category")
    color = variant.get("color_name")
    try:
        original = download(c, row["original_path"] or row["storage_path"])
        cutout = download(c, row["storage_path"]) if row["original_path"] and row["storage_path"] != row["original_path"] else None
        # Las otras fotos del mismo zapato (otros ángulos) ayudan a que la IA no invente detalles
        others = c.get("/rest/v1/variant_photos", params={
            "variant_id": f"eq.{row['variant_id']}", "id": f"neq.{photo_id}",
            "select": "storage_path,original_path", "order": "created_at", "limit": str(ai.MAX_EXTRA_ANGLES),
        })
        others.raise_for_status()
        extra = []
        for o in others.json():
            try:
                extra.append(download(c, o["original_path"] or o["storage_path"]))
            except httpx.HTTPError:
                pass
        image = ai.generate(original, cutout, category, color, attempt, extra)
        result = ai.check(original, image)
        path = f"{row['store_id']}/{row['variant_id']}/{uuid.uuid4()}-ai{attempt}.webp"
        up = c.post(f"/storage/v1/object/{BUCKET}/{path}", content=image,
                    headers={"Content-Type": "image/webp", "Cache-Control": "max-age=31536000"})
        up.raise_for_status()
        ins = c.post("/rest/v1/photo_ai_versions", json={
            "store_id": row["store_id"], "photo_id": photo_id, "attempt": attempt, "path": path, "check_result": result,
        }, headers={"Prefer": "return=minimal"})
        ins.raise_for_status()
        update_photo(c, photo_id, {"ai_status": "review", "ai_attempts": attempt, "ai_error": None})
        log.info("foto %s: versión IA %s lista (%s)", photo_id, attempt, result)
        return {"id": photo_id, "status": "review", "attempt": attempt}
    except Exception as e:  # noqa: BLE001
        # Un fallo técnico no gasta intento de la persona
        update_photo(c, photo_id, {"ai_status": "failed" if attempt == 1 else "review", "ai_error": str(e)[:500]})
        log.exception("IA falló en %s", photo_id)
        return {"id": photo_id, "status": "failed", "error": str(e)[:200]}


@app.post("/photos/{photo_id}/ai")
def process_ai(photo_id: str, authorization: str | None = Header(None)) -> dict:
    check_auth(authorization)
    with sb() as c:
        return run_ai(c, photo_id)


@app.post("/backup")
def run_backup(authorization: str | None = Header(None)) -> dict:
    """Respaldo semanal de todas las tiendas (lo llama un cron de Supabase)."""
    check_auth(authorization)
    with sb() as c:
        return backup.run(c)


@app.get("/health")
def health() -> dict:
    studio.session()  # carga el modelo (calienta la instancia)
    return {"ok": True}


@app.post("/photos/{photo_id}")
def process_one(photo_id: str, authorization: str | None = Header(None)) -> dict:
    check_auth(authorization)
    with sb() as c:
        return handle(c, photo_id)


@app.post("/pending")
def process_pending(limit: int = 10, authorization: str | None = Header(None)) -> dict:
    check_auth(authorization)
    with sb() as c:
        r = c.get(
            "/rest/v1/variant_photos",
            params={"studio_status": "eq.pending", "select": "id", "order": "created_at", "limit": str(min(limit, 25))},
        )
        r.raise_for_status()
        results = [handle(c, row["id"]) for row in r.json()]
    return {"processed": len(results), "results": results}


@app.post("/cutouts")
def process_cutouts(limit: int = 10, authorization: str | None = Header(None)) -> dict:
    """Recorta en transparente las portadas nuevas o cambiadas (para el catálogo)."""
    check_auth(authorization)
    done = []
    with sb() as c:
        r = c.post("/rest/v1/rpc/cutouts_pending", json={"p_limit": min(limit, 25)})
        r.raise_for_status()
        for row in r.json():
            patch: dict = {"cutout_src": row["src"]}
            try:
                out = studio.cutout(download(c, row["src"]))
                path = f"{row['store_id']}/{row['variant_id']}/cut-{uuid.uuid4()}.webp"
                up = c.post(f"/storage/v1/object/{BUCKET}/{path}", content=out,
                            headers={"Content-Type": "image/webp", "Cache-Control": "max-age=31536000"})
                up.raise_for_status()
                patch["cutout_path"] = path
                status = "done"
            except Exception as e:  # noqa: BLE001 — sin recorte, el catálogo usa la foto completa
                patch["cutout_path"] = None
                status = f"error: {str(e)[:120]}"
                log.exception("recorte falló en %s", row["id"])
            update_photo(c, row["id"], patch)
            if row.get("old_cutout") and row["old_cutout"] != patch.get("cutout_path"):
                c.request("DELETE", f"/storage/v1/object/{BUCKET}", json={"prefixes": [row["old_cutout"]]})
            done.append({"id": row["id"], "status": status})
    return {"processed": len(done), "results": done}
