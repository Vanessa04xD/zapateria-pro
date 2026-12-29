"""
Respaldo semanal: guarda una copia de los datos de cada tienda en el bucket privado "backups".

Archivo por tienda: backups/{store_id}/{AAAA-MM-DD}.json.gz  (se conservan los últimos KEEP).
Las huellas de búsqueda (embeddings) no se guardan: se recalculan desde las fotos.
"""
from __future__ import annotations

import gzip
import json
from datetime import datetime, timezone

import httpx

BACKUP_BUCKET = "backups"
KEEP = 8  # ~2 meses de respaldos semanales

# tabla -> columnas (None = todas). Todas tienen store_id.
TABLES: dict[str, str | None] = {
    "stores": None,
    "store_members": "store_id,user_id,role,display_name,email,created_at",
    "products": None,
    "variants": None,
    "variant_photos": "id,store_id,variant_id,storage_path,original_path,catalog_path,is_primary,created_at",
    "stock_movements": None,
    "sales": None,
    "sale_items": None,
    "sale_returns": None,
    "sale_return_items": None,
    "cash_closings": None,
}


def _rows(c: httpx.Client, table: str, cols: str | None, store_id: str) -> list[dict]:
    key = "id" if table == "stores" else "store_id"
    out, start = [], 0
    while True:
        r = c.get(f"/rest/v1/{table}", params={"select": cols or "*", key: f"eq.{store_id}"},
                  headers={"Range": f"{start}-{start + 999}"})
        r.raise_for_status()
        page = r.json()
        out.extend(page)
        if len(page) < 1000:
            return out
        start += 1000


def run(c: httpx.Client) -> dict:
    stores = c.get("/rest/v1/stores", params={"select": "id"})
    stores.raise_for_status()
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    done = []
    for s in stores.json():
        sid = s["id"]
        data = {"version": 1, "created_at": datetime.now(timezone.utc).isoformat(), "store_id": sid,
                "tables": {t: _rows(c, t, cols, sid) for t, cols in TABLES.items()}}
        blob = gzip.compress(json.dumps(data, ensure_ascii=False, default=str).encode())
        path = f"{sid}/{today}.json.gz"
        up = c.post(f"/storage/v1/object/{BACKUP_BUCKET}/{path}", content=blob,
                    headers={"Content-Type": "application/gzip", "x-upsert": "true"})
        up.raise_for_status()
        # Borra los respaldos más viejos
        lst = c.post(f"/storage/v1/object/list/{BACKUP_BUCKET}", json={"prefix": f"{sid}/", "limit": 100, "sortBy": {"column": "name", "order": "desc"}})
        lst.raise_for_status()
        old = [f"{sid}/{o['name']}" for o in lst.json()[KEEP:]]
        if old:
            c.request("DELETE", f"/storage/v1/object/{BACKUP_BUCKET}", json={"prefixes": old}).raise_for_status()
        done.append({"store": sid, "bytes": len(blob)})
    return {"date": today, "stores": done}
