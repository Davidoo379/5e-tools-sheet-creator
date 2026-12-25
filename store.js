// Character storage. Uses the local server (server.py) when it's running, so characters
// are shared files on that computer; otherwise saves in this browser's localStorage.
"use strict";

const Store = (() => {
  const PREFIX = "5e-sheet:";
  let mode = null; // "server" | "browser"

  async function detect() {
    if (mode) return mode;
    try {
      const res = await fetch("api/characters", { headers: { Accept: "application/json" } });
      const type = res.headers.get("content-type") || "";
      mode = res.ok && type.includes("application/json") ? "server" : "browser";
    } catch (e) {
      mode = "browser";
    }
    return mode;
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, Object.assign({ headers: { "Content-Type": "application/json" } }, opts));
    let data;
    try { data = await res.json(); } catch (e) { data = { error: `Unexpected response from the local server (${res.status})` }; }
    if (!res.ok) throw new Error(data.error || res.statusText);
    return data;
  }

  // ---- browser storage
  const key = (id) => `${PREFIX}char:${id}`;
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  function summarize(c) {
    return { id: c.id, name: c.name || "Unnamed character", summary: (c.classes || []).map((k) => `${k.name} ${k.level}`).join(" / "), updated: c.updated || 0 };
  }
  function readIndex() {
    try { return JSON.parse(localStorage.getItem(`${PREFIX}index`) || "[]"); } catch (e) { return []; }
  }
  function writeIndex(list) { localStorage.setItem(`${PREFIX}index`, JSON.stringify(list)); }
  function writeChar(c) {
    try {
      localStorage.setItem(key(c.id), JSON.stringify(c));
    } catch (e) {
      throw new Error("This browser's storage is full. Export your characters to back them up, then delete ones you don't need.");
    }
    const list = readIndex().filter((x) => x.id !== c.id);
    list.unshift(summarize(c));
    writeIndex(list);
  }

  return {
    get mode() { return mode; },
    detect,
    async list() {
      if ((await detect()) === "server") return api("api/characters");
      return readIndex().sort((a, b) => (b.updated || 0) - (a.updated || 0));
    },
    async get(id) {
      if ((await detect()) === "server") return api(`api/characters/${encodeURIComponent(id)}`);
      const raw = localStorage.getItem(key(id));
      if (!raw) throw new Error("Character not found");
      return JSON.parse(raw);
    },
    async create(c) {
      if ((await detect()) === "server") return api("api/characters", { method: "POST", body: JSON.stringify(c) });
      const out = Object.assign({}, c, { id: newId(), updated: Date.now() });
      writeChar(out);
      return out;
    },
    async update(c) {
      if ((await detect()) === "server") return api(`api/characters/${encodeURIComponent(c.id)}`, { method: "PUT", body: JSON.stringify(c) });
      c.updated = Date.now();
      writeChar(c);
      return { ok: true, updated: c.updated };
    },
    async remove(id) {
      if ((await detect()) === "server") return api(`api/characters/${encodeURIComponent(id)}`, { method: "DELETE" });
      localStorage.removeItem(key(id));
      writeIndex(readIndex().filter((x) => x.id !== id));
      return { ok: true };
    },
  };
})();
