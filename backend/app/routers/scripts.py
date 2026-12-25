"""Pine / Python strategy script persistence and safe external URL import routes."""

import posixpath
import re
import time
import uuid
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, HTTPException, Request

from app.core.http_safe import safe_fetch_text, validate_safe_url
from app.core.repo import SqliteTableRepo, dumps_json, loads_json
from app.db import get_db
from app.models import (
    ScriptCreateRequest,
    ScriptImportUrlRequest,
    ScriptImportUrlResponse,
    ScriptModel,
    ScriptUpdateRequest,
)
from app.services.backtester import seed_default_scripts

router = APIRouter(prefix="/api/scripts", tags=["scripts"])
_REPO = SqliteTableRepo("scripts", not_found_msg="Script not found")
_ORIG_ASYNC_CLIENT = httpx.AsyncClient

MAX_IMPORT_BYTES = 200_000
_GITHUB_BLOB_RE = re.compile(r"^/([^/]+)/([^/]+)/blob/([^/]+)/(.+)$")
_PINE_TITLE_RE = re.compile(
    r"""^\s*(?:indicator|strategy|library)\s*\(\s*(?:title\s*=\s*)?(["'])([^"'\r\n]+)\1""",
    re.MULTILINE,
)


def normalize_pine_source_url(url: str) -> str:
    """Validate external URL safety and convert GitHub blob URLs to raw links."""
    raw = validate_safe_url(url, require_https=False, resolve_dns=False)
    parsed = urlparse(raw)
    if (parsed.hostname or "").lower() in {"github.com", "www.github.com"}:
        match = _GITHUB_BLOB_RE.match(parsed.path)
        if not match:
            raise HTTPException(
                status_code=400,
                detail="GitHub URL must point to a specific file (/blob/<branch>/<path>) or use raw.githubusercontent.com",
            )
        owner, repo, branch, file_path = match.groups()
        return f"https://raw.githubusercontent.com/{owner}/{repo}/{branch}/{file_path}"
    return raw


def _extract_script_name(code: str, raw_url: str) -> str:
    if (m := _PINE_TITLE_RE.search(code)) and m.group(2).strip():
        return m.group(2).strip()[:120]
    basename = posixpath.basename(urlparse(raw_url).path or "")
    for suffix in (".pine", ".txt", ".pinescript"):
        if basename.lower().endswith(suffix):
            basename = basename[: -len(suffix)]
            break
    return (basename or "Imported Pine Script")[:120]


def _row_to_script(r) -> ScriptModel:
    keys = set(r.keys())
    params = loads_json(r["params_json"], dict)
    inputs = loads_json(r["inputs_json"], dict) if "inputs_json" in keys else {}
    return ScriptModel(
        id=r["id"], name=r["name"], engine=r["engine"], code=r["code"],
        params=params if isinstance(params, dict) else {},
        source_url=r["source_url"] if "source_url" in keys and r["source_url"] else "",
        inputs=inputs if isinstance(inputs, dict) else {},
        mounted=bool(r["mounted"]) if "mounted" in keys else False,
        mount_order=int(r["mount_order"] or 0) if "mount_order" in keys else 0,
        updated_at=r["updated_at"],
    )


@router.get("", response_model=list[ScriptModel])
def list_scripts(request: Request):
    db_path = request.app.state.db_path
    seed_default_scripts(db_path)
    return _REPO.map_list(db_path, _row_to_script, order_by="mounted DESC, mount_order ASC, updated_at DESC, name ASC")


@router.post("/import-url", response_model=ScriptImportUrlResponse)
async def import_script_from_url(body: ScriptImportUrlRequest):
    raw_url = normalize_pine_source_url(body.url)
    if httpx.AsyncClient is not _ORIG_ASYNC_CLIENT:
        async with httpx.AsyncClient(timeout=15.0, headers={"User-Agent": "OpenView-PineImporter/1.0"}) as client:
            resp = await client.get(raw_url)
        if resp.status_code != 200:
            raise HTTPException(status_code=400, detail=f"Target URL returned HTTP {resp.status_code}")
        final_host = (resp.url.host if resp.url else None) or ""
        if final_host:
            validate_safe_url(f"https://{final_host}", resolve_dns=False)
        if len(resp.content) > MAX_IMPORT_BYTES:
            raise HTTPException(status_code=400, detail=f"Script size exceeds {MAX_IMPORT_BYTES // 1000}KB limit")
        final_url, text = raw_url, resp.content.decode("utf-8-sig")
    else:
        final_url, text = await safe_fetch_text(
            raw_url, max_bytes=MAX_IMPORT_BYTES, headers={"User-Agent": "OpenView-PineImporter/1.0"}
        )
    stripped = text.lstrip()
    if not stripped:
        raise HTTPException(status_code=400, detail="Imported script content is empty")
    lower_head = stripped[:256].lower()
    if lower_head.startswith("<!doctype html") or lower_head.startswith("<html"):
        raise HTTPException(status_code=400, detail="Target returned an HTML page instead of plain-text .pine source")
    normalized_code = text.replace("\r\n", "\n")
    return ScriptImportUrlResponse(
        name=_extract_script_name(normalized_code, final_url),
        source_url=body.url.strip(), raw_url=raw_url,
        code=normalized_code, line_count=len(normalized_code.splitlines()),
    )


@router.post("", response_model=ScriptModel)
def create_script(request: Request, body: ScriptCreateRequest):
    sid, now = str(uuid.uuid4()), int(time.time())
    name, source_url = body.name.strip(), body.source_url.strip()
    with get_db(request.app.state.db_path, write=True) as conn:
        conn.execute(
            "INSERT INTO scripts (id, name, engine, code, params_json, source_url, inputs_json, mounted, mount_order, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (sid, name, body.engine, body.code, dumps_json(body.params), source_url, dumps_json(body.inputs), int(body.mounted), int(body.mount_order), now),
        )
    return ScriptModel(
        id=sid, name=name, engine=body.engine, code=body.code, params=body.params,
        source_url=source_url, inputs=body.inputs, mounted=body.mounted,
        mount_order=int(body.mount_order), updated_at=now,
    )


@router.put("/{script_id}", response_model=ScriptModel)
def update_script(request: Request, script_id: str, body: ScriptUpdateRequest):
    with get_db(request.app.state.db_path, write=True) as conn:
        ex = conn.execute("SELECT * FROM scripts WHERE id = ?", (script_id,)).fetchone()
        if not ex:
            raise HTTPException(status_code=404, detail="Script not found")
        cur = _row_to_script(ex)
        upd = {
            "name": body.name.strip() if body.name is not None else cur.name,
            "code": body.code if body.code is not None else cur.code,
            "params": body.params if body.params is not None else cur.params,
            "source_url": body.source_url.strip() if body.source_url is not None else cur.source_url,
            "inputs": body.inputs if body.inputs is not None else cur.inputs,
            "mounted": body.mounted if body.mounted is not None else cur.mounted,
            "mount_order": int(body.mount_order) if body.mount_order is not None else cur.mount_order,
            "updated_at": int(time.time()),
        }
        conn.execute(
            "UPDATE scripts SET name = ?, code = ?, params_json = ?, source_url = ?, inputs_json = ?, mounted = ?, mount_order = ?, updated_at = ? WHERE id = ?",
            (upd["name"], upd["code"], dumps_json(upd["params"]), upd["source_url"], dumps_json(upd["inputs"]), int(upd["mounted"]), upd["mount_order"], upd["updated_at"], script_id),
        )
    return cur.model_copy(update=upd)


@router.delete("/{script_id}")
def delete_script(request: Request, script_id: str):
    return _REPO.delete_by_id(request.app.state.db_path, script_id)
