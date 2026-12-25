#!/usr/bin/env python3
"""
Optional local server for the 5e.tools character sheet.

The sheet works without it (e.g. on GitHub Pages, where characters are saved in
the browser). Run this server when you want characters saved as files on this
computer and shared with your other devices, e.g. over Tailscale.

Standard library only:
    python3 server.py                            # http://localhost:5050
    HOST=127.0.0.1,100.x.y.z python3 server.py   # also serve on a Tailscale IP
"""

import json
import os
import re
import sys
import threading
import time
import urllib.parse
import uuid
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
CHAR_DIR = os.path.join(ROOT, "characters")
PORT = int(os.environ.get("PORT", "5050"))

# Only the app's own files are served; nothing else in the folder is exposed.
STATIC_FILES = {"index.html", "style.css", "app.js", "data.js", "store.js", "render.js", "rules.js", "spellbook.js"}
_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


class BadRequest(Exception):
    pass


def char_path(cid):
    if not _ID_RE.match(cid or ""):
        raise BadRequest("Invalid character id")
    return os.path.join(CHAR_DIR, cid + ".json")


def list_characters():
    os.makedirs(CHAR_DIR, exist_ok=True)
    out = []
    for fn in os.listdir(CHAR_DIR):
        if not fn.endswith(".json"):
            continue
        try:
            with open(os.path.join(CHAR_DIR, fn), encoding="utf-8") as fh:
                c = json.load(fh)
            classes = " / ".join("%s %s" % (k.get("name", ""), k.get("level", "")) for k in c.get("classes", []))
            out.append({"id": c.get("id"), "name": c.get("name") or "Unnamed character", "summary": classes,
                        "updated": c.get("updated", 0)})
        except (OSError, ValueError):
            continue
    out.sort(key=lambda c: -(c.get("updated") or 0))
    return out


def write_char(c):
    os.makedirs(CHAR_DIR, exist_ok=True)
    p = char_path(c["id"])
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(c, fh, indent=1)
    os.replace(tmp, p)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def log_message(self, fmt, *args):
        if "/api/" in (self.path or ""):
            sys.stderr.write("%s\n" % (fmt % args))

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > 20 * 1024 * 1024:
            raise BadRequest("Request too large")
        return json.loads(self.rfile.read(n).decode("utf-8") or "{}")

    def _route(self, method):
        path = urllib.parse.urlparse(self.path).path
        try:
            if path == "/api/characters" and method == "GET":
                return self._json(200, list_characters())
            if path == "/api/characters" and method == "POST":
                c = self._body()
                c["id"] = uuid.uuid4().hex[:12]
                c["updated"] = int(time.time() * 1000)
                write_char(c)
                return self._json(200, c)
            m = re.match(r"^/api/characters/([^/]+)$", path)
            if m:
                p = char_path(m.group(1))
                if method == "GET":
                    if not os.path.exists(p):
                        return self._json(404, {"error": "Character not found"})
                    with open(p, encoding="utf-8") as fh:
                        return self._json(200, json.load(fh))
                if method == "PUT":
                    c = self._body()
                    c["id"] = m.group(1)
                    c["updated"] = int(time.time() * 1000)
                    write_char(c)
                    return self._json(200, {"ok": True, "updated": c["updated"]})
                if method == "DELETE":
                    if os.path.exists(p):
                        os.remove(p)
                    return self._json(200, {"ok": True})
            if path.startswith("/api/"):
                return self._json(404, {"error": "Unknown endpoint"})
        except BadRequest as e:
            return self._json(400, {"error": str(e)})
        except Exception as e:  # noqa
            import traceback
            traceback.print_exc()
            return self._json(500, {"error": "Server error: %s" % e})

        if method != "GET":
            return self._json(405, {"error": "Method not allowed"})
        name = path.lstrip("/") or "index.html"
        if name not in STATIC_FILES:
            self.send_error(404)
            return
        self.path = "/" + name
        return super().do_GET()

    def do_GET(self):
        self._route("GET")

    def do_POST(self):
        self._route("POST")

    def do_PUT(self):
        self._route("PUT")

    def do_DELETE(self):
        self._route("DELETE")


def main():
    os.makedirs(CHAR_DIR, exist_ok=True)
    hosts = [h.strip() for h in os.environ.get("HOST", "127.0.0.1").split(",") if h.strip()]
    servers = []
    for host in hosts:
        try:
            servers.append(ThreadingHTTPServer((host, PORT), Handler))
        except OSError as e:
            print("Couldn't listen on %s:%d (%s)" % (host, PORT, e))
    if not servers:
        sys.exit(1)
    for s in servers[1:]:
        threading.Thread(target=s.serve_forever, daemon=True).start()
    for s in servers:
        host = s.server_address[0]
        print("Character sheet running at http://%s:%d" % ("localhost" if host == "127.0.0.1" else host, PORT))
    print("(Ctrl+C to stop)")
    try:
        servers[0].serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
