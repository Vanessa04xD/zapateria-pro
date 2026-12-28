"""
API del estudio de fotos de Horma (Cloud Run).

- POST /photos/{photo_id}   procesa una foto (lo llama Supabase al subir una foto)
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

import studio

log = logging.getLogger("studio")
logging.basicConfig(level=logging.INFO)

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
TOKEN = os.environ.get("STUDIO_TOKEN", "")
BUCKET = "shoe-photos"
MAX_ATTEMPTS = 3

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
        params={"id": f"eq.{photo_id}", "select": "id,store_id,variant_id,storage_path,original_path,studio_status,studio_attempts"},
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
        return {"id": photo_id, "status": "done"}
    except Exception as e:  # noqa: BLE001 — se registra y se reintenta luego
        status = "failed" if attempts >= MAX_ATTEMPTS else "pending"
        update_photo(c, photo_id, {"studio_status": status, "studio_error": str(e)[:500]})
        log.exception("error procesando %s", photo_id)
        return {"id": photo_id, "status": status, "error": str(e)[:200]}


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
