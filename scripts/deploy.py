#!/usr/bin/env python3
"""Deploy OpenCard Status Worker to Cloudflare (Workers + KV + Cron + custom domain).

Required environment variables (kept in the vault, never in the repo):
  CLOUDFLARE_STATUS_TOKEN   Cloudflare API token (Workers Scripts/KV/Pages Edit, DNS/Workers Routes Edit on opencard.uk)
  STATUS_ADMIN_TOKEN        Admin API token (issued by `vault`)
  RESEND_API_KEY            Resend API key (sending access) for status@opencard.uk alerts
  UPSTASH_REDIS_REST_URL    Upstash Redis REST URL (opencard-edge, vault)
  UPSTASH_REDIS_REST_TOKEN  Upstash Redis REST token (opencard-edge, vault)

Usage:
  CLOUDFLARE_STATUS_TOKEN="$CLOUDFLARE_STATUS_TOKEN" STATUS_ADMIN_TOKEN="$STATUS_ADMIN_TOKEN" \
  RESEND_API_KEY="$RESEND_API_KEY" UPSTASH_REDIS_REST_URL="$UPSTASH_REDIS_REST_URL" \
  UPSTASH_REDIS_REST_TOKEN="$UPSTASH_REDIS_REST_TOKEN" python3 scripts/deploy.py
"""
import json
import os
import sys
import urllib.error
import urllib.request
import uuid
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build  # noqa: E402

API = "https://api.cloudflare.com/client/v4"
ACCOUNT = os.environ.get("CF_ACCOUNT_ID", "c8d5330266914c4549b5ae3da3c9ecc0")
ZONE = os.environ.get("CF_ZONE_ID", "b58b38737d539b37cc30974e150d837d")
WORKER = "opencard-status"
KV_TITLE = "opencard-status"
HOSTNAME = "status.opencard.uk"
TOKEN = os.environ.get("CLOUDFLARE_STATUS_TOKEN", "")
ADMIN_TOKEN = os.environ.get("STATUS_ADMIN_TOKEN", "")
RESEND_KEY = os.environ.get("RESEND_API_KEY", "")
UPSTASH_URL = os.environ.get("UPSTASH_REDIS_REST_URL", "")
UPSTASH_TOKEN = os.environ.get("UPSTASH_REDIS_REST_TOKEN", "")


def multipart(fields):
    boundary = "----ocstatus" + uuid.uuid4().hex
    out = []
    for name, value, filename, ctype in fields:
        out.append(f"--{boundary}\r\n".encode())
        if filename is not None:
            out.append(f'Content-Disposition: form-data; name="{name}"; filename="{filename}"\r\n'.encode())
            out.append(f"Content-Type: {ctype or 'application/octet-stream'}\r\n\r\n".encode())
            out.append(value if isinstance(value, bytes) else value.encode())
            out.append(b"\r\n")
        else:
            out.append(f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode())
            out.append(value if isinstance(value, bytes) else str(value).encode())
            out.append(b"\r\n")
    out.append(f"--{boundary}--\r\n".encode())
    return b"".join(out), f"multipart/form-data; boundary={boundary}"


def api(method, path, data=None, body=None, content_type=None):
    url = API + path
    headers = {"Authorization": f"Bearer {TOKEN}"}
    if content_type:
        headers["Content-Type"] = content_type
    if data is not None:
        body = json.dumps(data).encode()
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, {"raw": raw.decode(errors="replace")}


def ensure_kv():
    st, r = api("GET", f"/accounts/{ACCOUNT}/storage/kv/namespaces?per_page=100")
    if st != 200:
        raise SystemExit(f"KV list failed: {st} {r}")
    for ns in r.get("result", []):
        if ns.get("title") == KV_TITLE:
            return ns["id"]
    st, r = api("POST", f"/accounts/{ACCOUNT}/storage/kv/namespaces", {"title": KV_TITLE})
    if st != 200 or not r.get("success"):
        raise SystemExit(f"KV create failed: {st} {r}")
    return r["result"]["id"]


def upload_worker(kv_id):
    dist = build.build()
    script = dist.read_bytes()
    metadata = {
        "main_module": "worker.js",
        "compatibility_date": "2026-12-01",
        "bindings": [
            {"type": "kv_namespace", "name": "STATUS_KV", "namespace_id": kv_id},
            {"type": "secret_text", "name": "STATUS_ADMIN_TOKEN", "text": ADMIN_TOKEN},
            {"type": "secret_text", "name": "RESEND_API_KEY", "text": RESEND_KEY},
            {"type": "secret_text", "name": "UPSTASH_REDIS_REST_URL", "text": UPSTASH_URL},
            {"type": "secret_text", "name": "UPSTASH_REDIS_REST_TOKEN", "text": UPSTASH_TOKEN},
            {"type": "plain_text", "name": "SITE_URL", "text": "https://status.opencard.uk"},
            {"type": "service", "name": "SVC_DEVELOPERS", "service": "opencard-developers", "environment": "production"},
            {"type": "service", "name": "SVC_SUPPORT", "service": "opencard-support", "environment": "production"},
            {"type": "service", "name": "SVC_BLOG", "service": "opencard-blog", "environment": "production"},
            {"type": "service", "name": "SVC_PASTE", "service": "opencard-paste", "environment": "production"},
            {"type": "service", "name": "SVC_GO", "service": "opencard-go", "environment": "production"},
        ],
    }
    body, ctype = multipart([
        ("metadata", json.dumps(metadata), None, "application/json"),
        ("worker.js", script, "worker.js", "application/javascript+module"),
    ])
    st, r = api("PUT", f"/accounts/{ACCOUNT}/workers/scripts/{WORKER}", body=body, content_type=ctype)
    if st != 200 or not r.get("success"):
        raise SystemExit(f"Worker upload failed: {st} {json.dumps(r)[:800]}")
    print("worker uploaded:", r.get("result", {}).get("modified_on") or "ok")


def put_schedules():
    st, r = api("GET", f"/accounts/{ACCOUNT}/workers/scripts/{WORKER}/schedules")
    if st == 200 and r.get("success"):
        crons = [x.get("cron") for x in (r.get("result", {}).get("schedules") or [])]
        if crons == ["*/5 * * * *"]:
            print("cron schedule already set: */5 * * * *")
            return True
    st, r = api("PUT", f"/accounts/{ACCOUNT}/workers/scripts/{WORKER}/schedules", [{"cron": "*/5 * * * *"}])
    if st != 200 or not r.get("success"):
        print("schedule failed:", st, json.dumps(r)[:400])
        return False
    print("cron schedule set: */5 * * * *")
    return True


def ensure_custom_domain():
    st, r = api("GET", f"/accounts/{ACCOUNT}/workers/domains")
    if st == 200:
        for d in r.get("result", []):
            if d.get("hostname") == HOSTNAME and d.get("service") == WORKER:
                print("custom domain already attached:", HOSTNAME)
                return True
    payload = {"environment": "production", "hostname": HOSTNAME, "service": WORKER, "zone_id": ZONE}
    st, r = api("POST", f"/accounts/{ACCOUNT}/workers/domains", payload)
    if st == 200 and r.get("success"):
        print("custom domain attached:", HOSTNAME, "->", WORKER)
        return True
    print("custom domain attach failed:", st, json.dumps(r)[:500])
    # fallback: proxied placeholder record + Worker route
    st2, r2 = api("POST", f"/zones/{ZONE}/dns_records", {"type": "AAAA", "name": "status", "content": "100::", "proxied": True, "ttl": 1})
    print("fallback DNS:", st2, json.dumps(r2)[:200])
    st3, r3 = api("POST", f"/zones/{ZONE}/workers/routes", {"pattern": "status.opencard.uk/*", "script": WORKER})
    print("fallback route:", st3, json.dumps(r3)[:300])
    return False


def main():
    if not TOKEN or not ADMIN_TOKEN or not RESEND_KEY or not UPSTASH_URL or not UPSTASH_TOKEN:
        raise SystemExit("missing env: CLOUDFLARE_STATUS_TOKEN / STATUS_ADMIN_TOKEN / RESEND_API_KEY / UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN")
    kv_id = ensure_kv()
    print("kv namespace:", kv_id)
    upload_worker(kv_id)
    put_schedules()
    ensure_custom_domain()
    print("done.")


if __name__ == "__main__":
    main()
