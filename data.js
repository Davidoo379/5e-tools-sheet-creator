// Resolves 5e.tools links into data, in the browser.
// 5e.tools itself blocks automated requests, so entries are looked up in the
// open-source 5etools data (GitHub mirror, via the jsDelivr CDN), which allows cross-site fetches.
"use strict";

const Data = (() => {
  // Same files from two places: the jsDelivr CDN first (made for this kind of traffic),
  // then GitHub directly if the CDN fails. A custom data URL replaces both.
  const DEFAULT_BASES = [
    "https://cdn.jsdelivr.net/gh/5etools-mirror-3/5etools-src@main/data",
    "https://raw.githubusercontent.com/5etools-mirror-3/5etools-src/main/data",
  ];
  const custom = localStorage.getItem("5e-sheet:data-url");
  const BASES = custom ? [custom.replace(/\/+$/, "")] : DEFAULT_BASES;
  const BASE = BASES[0];
  const CACHE_NAME = "5e-sheet-data-v1";
  const CACHE_KEY = (path) => `https://5e-sheet.local/data/${path}`;
  const TTL = 7 * 24 * 3600 * 1000;
  const mem = new Map();

  class ResolveError extends Error {}
  // Thrown when the data servers can't be reached (as opposed to a bad link).
  const downloadError = (msg) => Object.assign(new ResolveError(msg), { download: true });

  // ---------------------------------------------------------------- fetching

  async function fetchFresh(path) {
    let lastStatus = null;
    for (const base of BASES) {
      let res;
      try { res = await fetch(`${base}/${path}`); } catch (e) { lastStatus = "network"; continue; }
      if (res.ok) return res;
      if (res.status === 404) throw new ResolveError(`Data file not found: ${path}`);
      lastStatus = res.status;
    }
    if (lastStatus === "network") throw downloadError("Couldn't download 5e.tools data. Check your internet connection.");
    if (lastStatus === 429) throw downloadError("The 5e.tools data servers are limiting downloads from your connection right now. Wait a few minutes and try again.");
    throw downloadError(`Couldn't download 5e.tools data (HTTP ${lastStatus}). Try again in a moment.`);
  }

  async function fetchData(path) {
    if (mem.has(path)) return mem.get(path);
    const p = (async () => {
      // Cache Storage only exists on https/localhost; elsewhere fall back to memory only.
      const cache = typeof caches !== "undefined" ? await caches.open(CACHE_NAME).catch(() => null) : null;
      if (cache) {
        const hit = await cache.match(CACHE_KEY(path));
        const at = hit && Number(hit.headers.get("x-cached-at"));
        if (hit && Date.now() - at < TTL) return hit.json();
        try {
          const res = await fetchFresh(path);
          const text = await res.text();
          await cache.put(CACHE_KEY(path), new Response(text, { headers: { "content-type": "application/json", "x-cached-at": String(Date.now()) } })).catch(() => {});
          return JSON.parse(text);
        } catch (e) {
          if (hit) return hit.json(); // stale beats nothing
          throw e;
        }
      }
      return (await fetchFresh(path)).json();
    })();
    mem.set(path, p);
    p.catch(() => mem.delete(path));
    return p;
  }

  async function clearCache() {
    mem.clear();
    if (typeof caches !== "undefined") await caches.delete(CACHE_NAME).catch(() => {});
  }

  // ---------------------------------------------------------------- helpers

  const lc = (s) => String(s ?? "").trim().toLowerCase();
  const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
  const unq = (s) => { try { return decodeURIComponent(s); } catch (e) { return s; } };
  const notFound = (what, name, source) => new ResolveError(`Couldn't find ${what}"${name}" (${String(source).toUpperCase()}) in the 5e.tools data.`);

  function findEntity(list, name, source) {
    const n = lc(name), s = lc(source);
    let fallback = null;
    for (const e of list || []) {
      if (lc(e.name) !== n) continue;
      if (!s || lc(e.source) === s) return e;
      if (!fallback) fallback = e;
    }
    return s ? null : fallback;
  }

  function applyMod(obj, mods) {
    for (const [prop, opsRaw] of Object.entries(mods || {})) {
      if (prop === "*") continue;
      for (const op of Array.isArray(opsRaw) ? opsRaw : [opsRaw]) {
        if (!op || typeof op !== "object") continue;
        const items = op.items == null ? null : Array.isArray(op.items) ? op.items : [op.items];
        const cur = obj[prop];
        switch (op.mode) {
          case "appendArr": obj[prop] = (cur || []).concat(items || []); break;
          case "prependArr": obj[prop] = (items || []).concat(cur || []); break;
          case "insertArr": { const arr = (cur || []).slice(); const i = op.index ?? arr.length; arr.splice(i, 0, ...(items || [])); obj[prop] = arr; break; }
          case "replaceArr": {
            if (!cur) break;
            const target = typeof op.replace === "object" ? op.replace.index : op.replace;
            obj[prop] = cur.flatMap((it) => ((it && it.name) || it) === target ? items || [] : [it]);
            break;
          }
          case "removeArr": {
            if (!cur) break;
            const names = op.names == null ? [] : Array.isArray(op.names) ? op.names : [op.names];
            obj[prop] = cur.filter((it) => !(it && typeof it === "object" && names.includes(it.name)) && !names.includes(it));
            break;
          }
          case "appendIfNotExistsArr": {
            const arr = (cur || []).slice();
            (items || []).forEach((it) => { if (!arr.some((x) => JSON.stringify(x) === JSON.stringify(it))) arr.push(it); });
            obj[prop] = arr;
            break;
          }
          default: break;
        }
      }
    }
    return obj;
  }

  const COPY_DROP = ["srd", "srd52", "basicRules", "basicRules2024", "reprintedAs", "_versions", "hasFluff", "hasFluffImages"];

  async function resolveCopy(entity, lookup, depth = 0) {
    if (!entity || typeof entity !== "object" || !entity._copy || depth > 5) return entity;
    const meta = entity._copy;
    let parent = await lookup(meta);
    if (!parent) { const out = Object.assign({}, entity); delete out._copy; return out; }
    parent = await resolveCopy(parent, lookup, depth + 1);
    const out = clone(parent);
    COPY_DROP.forEach((k) => delete out[k]);
    for (const [k, v] of Object.entries(entity)) if (k !== "_copy") out[k] = v;
    applyMod(out, meta._mod);
    return out;
  }

  function parseUrl(url) {
    url = String(url || "").trim();
    if (!url) throw new ResolveError("Paste a 5e.tools link, e.g. https://5e.tools/spells.html#fireball_xphb");
    if (!url.includes("://") && !url.startsWith("#")) url = `https://${url}`;
    let u;
    try { u = new URL(url); } catch (e) { throw new ResolveError(`That doesn't look like a link: ${url}`); }
    const page = u.pathname.split("/").pop() || "";
    const frag = u.hash.replace(/^#/, "");
    if (!page.endsWith(".html")) throw new ResolveError(`That doesn't look like a 5e.tools page link: ${url}`);
    if (!frag) throw new ResolveError("The link has no entry selected. Open an entry on 5e.tools and copy the link with the #name_source part.");
    const parts = frag.split(",");
    const main = parts[0];
    const i = main.lastIndexOf("_");
    if (i < 0) throw new ResolveError(`Couldn't read the entry name and source from this link: #${frag}`);
    return { page, name: unq(main.slice(0, i)), source: unq(main.slice(i + 1)), extra: parts.slice(1) };
  }

  // ---------------------------------------------------------------- per-page resolvers

  async function indexedLookup(folder, name, source, key) {
    const index = await fetchData(`${folder}/index.json`);
    const fname = Object.entries(index).find(([src]) => lc(src) === lc(source));
    const files = fname ? [fname[1]] : Object.values(index);
    for (const f of files) {
      const data = await fetchData(`${folder}/${f}`);
      const ent = findEntity(data[key], name, fname ? source : null);
      if (ent) {
        const lookup = async (meta) => {
          const found = findEntity(data[key], meta.name, meta.source);
          if (!found && meta.source) { try { return await indexedLookup(folder, meta.name, meta.source, key); } catch (e) { return null; } }
          return found;
        };
        return resolveCopy(ent, lookup);
      }
    }
    throw notFound("", name, source);
  }

  const resolveSpell = async (name, source) => ({ kind: "spell", entry: await indexedLookup("spells", name, source, "spell") });
  const resolveMonster = async (name, source) => ({ kind: "monster", entry: await indexedLookup("bestiary", name, source, "monster") });

  function simple(file, key, kind) {
    return async (name, source) => {
      const data = await fetchData(file);
      const ent = findEntity(data[key], name, source);
      if (!ent) throw notFound("", name, source);
      return { kind, entry: await resolveCopy(ent, async (m) => findEntity(data[key], m.name, m.source)) };
    };
  }

  function mergeSubrace(race, subIn) {
    const out = clone(race);
    ["subraces", "srd", "srd52", "basicRules", "basicRules2024", "_versions", "reprintedAs", "hasFluff", "hasFluffImages"].forEach((k) => delete out[k]);
    const sub = clone(subIn);
    if (sub.name) out.name = `${race.name} (${sub.name})`;
    delete sub.name; delete sub.raceName; delete sub.raceSource;
    const overwrite = sub.overwrite || {};
    delete sub.overwrite;
    if (sub.ability) {
      if (overwrite.ability || !out.ability) out.ability = sub.ability.map(() => ({}));
      sub.ability.forEach((obj, i) => { if (i < out.ability.length) Object.assign(out.ability[i], obj); });
      delete sub.ability;
    }
    if (sub.entries) {
      const entries = (out.entries || []).slice();
      for (const ent of sub.entries) {
        const ow = ent && typeof ent === "object" && ent.data && ent.data.overwrite;
        if (ow) {
          const idx = entries.findIndex((e) => e && typeof e === "object" && lc(e.name) === lc(ow));
          if (idx >= 0) { entries[idx] = ent; continue; }
        }
        entries.push(ent);
      }
      out.entries = entries;
      delete sub.entries;
    }
    const MERGE = ["skillProficiencies", "languageProficiencies", "toolProficiencies", "weaponProficiencies", "armorProficiencies", "resist", "traitTags"];
    for (const [k, v] of Object.entries(sub)) {
      if (MERGE.includes(k) && Array.isArray(out[k]) && Array.isArray(v) && !overwrite[k]) { out[k] = out[k].concat(v); continue; }
      out[k] = v;
    }
    return out;
  }

  async function resolveRace(name, source) {
    const data = await fetchData("races.json");
    const races = data.race || [], subs = data.subrace || [];
    const raceLookup = async (m) => findEntity(races, m.name, m.source);
    const ent = findEntity(races, name, source);
    if (ent) return { kind: "race", entry: await resolveCopy(ent, raceLookup) };

    const m = /^(.*?)\s*\((.*)\)$/.exec(name);
    if (m) {
      for (const [raceName, subName] of [[m[1], m[2]], [m[2], m[1]]]) {
        const sub = subs.find((s) => lc(s.raceName) === lc(raceName) && lc(s.name) === lc(subName) && lc(s.source) === lc(source));
        if (!sub) continue;
        const subRes = await resolveCopy(sub, async (meta) => subs.find((s) => lc(s.name) === lc(meta.name) && lc(s.source) === lc(meta.source) && lc(s.raceName) === lc(meta.raceName)) || null);
        const base = findEntity(races, sub.raceName, sub.raceSource);
        if (base) {
          const merged = mergeSubrace(await resolveCopy(base, raceLookup), subRes);
          merged.name = `${base.name} (${sub.name})`;
          return { kind: "race", entry: merged };
        }
      }
    }
    const unnamed = subs.find((s) => lc(s.raceName) === lc(name) && !s.name && lc(s.source) === lc(source));
    if (unnamed) {
      const base = findEntity(races, unnamed.raceName, unnamed.raceSource);
      if (base) return { kind: "race", entry: mergeSubrace(await resolveCopy(base, raceLookup), unnamed) };
    }
    throw notFound("species ", name, source);
  }

  const DMG_TYPES = { A: "acid", B: "bludgeoning", C: "cold", F: "fire", O: "force", L: "lightning", N: "necrotic", P: "piercing", I: "poison", Y: "psychic", R: "radiant", S: "slashing", T: "thunder" };

  function template(value, ctx) {
    if (typeof value === "string") {
      return value.replace(/\{=(\w+)(?:\/(\w+))?\}/g, (all, key, mod) => {
        let v = ctx[key];
        if (v == null) return all;
        v = String(v);
        if (mod === "l") v = v.toLowerCase();
        else if (mod === "u") v = v.toUpperCase();
        else if (mod === "a") v = (/^[aeiou]/i.test(v) ? "an " : "a ") + v;
        return v;
      });
    }
    if (Array.isArray(value)) return value.map((v) => template(v, ctx));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, template(v, ctx)]));
    return value;
  }

  function requiresOk(base, requires) {
    if (!requires || !requires.length) return true;
    return requires.some((req) => Object.entries(req).every(([k, v]) => {
      let bv = base[k];
      if (k === "type") { bv = String(bv || "").split("|")[0]; v = String(v || "").split("|")[0]; }
      return bv === v;
    }));
  }

  const ITEM_DROP = ["srd", "srd52", "basicRules", "basicRules2024", "page", "reprintedAs", "hasFluff", "hasFluffImages"];

  async function resolveItem(name, source) {
    const [itemsData, baseData] = await Promise.all([fetchData("items.json"), fetchData("items-base.json")]);
    const allItems = (itemsData.item || []).concat(itemsData.itemGroup || []);
    const baseItems = baseData.baseitem || [];
    const lookup = async (m) => findEntity(allItems, m.name, m.source) || findEntity(baseItems, m.name, m.source);

    for (const pool of [allItems, baseItems]) {
      let ent = findEntity(pool, name, source);
      if (!ent) continue;
      ent = await resolveCopy(ent, lookup);
      if (ent.baseItem) {
        const [bname, bsrc] = ent.baseItem.split("|");
        const base = findEntity(baseItems, bname, bsrc || "DMG") || findEntity(baseItems, bname);
        if (base) {
          const out = clone(base);
          ITEM_DROP.concat(["value"]).forEach((k) => delete out[k]);
          Object.assign(out, clone(ent));
          out._baseName = base.name;
          ent = out;
        }
      }
      return { kind: "item", entry: ent };
    }

    // Magic variants: generic ("Flame Tongue") or specific ("+1 Longsword")
    const variants = (await fetchData("magicvariants.json")).magicvariant || [];
    for (const v of variants) {
      const inh = v.inherits || {};
      if (lc(v.name) === lc(name) && lc(inh.source) === lc(source)) {
        const out = Object.assign({}, inh, { name: v.name, type: v.type, _generic: true });
        return { kind: "item", entry: template(out, { baseName: "item" }) };
      }
    }
    const n = lc(name);
    let best = null;
    for (const v of variants) {
      const inh = v.inherits || {};
      const prefix = lc(inh.namePrefix), suffix = lc(inh.nameSuffix);
      if (!(prefix || suffix) || !n.startsWith(prefix) || !n.endsWith(suffix)) continue;
      const baseName = n.slice(prefix.length, suffix ? n.length - suffix.length : undefined).trim();
      let cands = baseItems.filter((b) => lc(b.name) === baseName && requiresOk(b, v.requires));
      if (v.excludes) cands = cands.filter((b) => !Object.entries(v.excludes).every(([k, val]) => b[k] === val));
      if (!cands.length) continue;
      const exact = lc(inh.source) === lc(source);
      if (!best || (exact && !best.exact)) {
        const base = cands.find((b) => b.edition === v.edition) || cands.find((b) => lc(b.source) === "xphb") || cands[0];
        best = { exact, v, base };
        if (exact) break;
      }
    }
    if (best) {
      const { v, base } = best;
      const inh = Object.assign({}, v.inherits);
      const out = clone(base);
      ITEM_DROP.forEach((k) => delete out[k]);
      const prefix = inh.namePrefix || "", suffix = inh.nameSuffix || "";
      delete inh.namePrefix; delete inh.nameSuffix;
      const ctx = Object.assign({}, out, inh, { baseName: base.name, dmgType: DMG_TYPES[base.dmgType] || base.dmgType });
      for (const [k, val] of Object.entries(inh)) if (k !== "entries") out[k] = val;
      out.entries = template(inh.entries || [], ctx).concat(base.entries || []);
      out.name = `${prefix}${base.name}${suffix}`;
      out._baseName = base.name;
      return { kind: "item", entry: out };
    }
    throw notFound("item ", name, source);
  }

  // ---- classes

  async function classFile(className) {
    const index = await fetchData("class/index.json");
    const key = lc(className).replace(/[^a-z0-9]/g, "");
    const hit = Object.entries(index).find(([k]) => lc(k).replace(/[^a-z0-9]/g, "") === key);
    if (!hit) throw new ResolveError(`Couldn't find class "${className}" in the 5e.tools data.`);
    return fetchData(`class/${hit[1]}`);
  }

  function parseClassFeatureUid(uid) {
    const p = String(uid).split("|");
    while (p.length < 5) p.push("");
    const clsSrc = p[2] || "PHB";
    return { name: p[0], cls: p[1], clsSrc, level: parseInt(p[3] || "0", 10), source: p[4] || clsSrc };
  }

  function parseSubclassFeatureUid(uid) {
    const p = String(uid).split("|");
    while (p.length < 7) p.push("");
    const clsSrc = p[2] || "PHB";
    const scSrc = p[4] || clsSrc;
    return { name: p[0], cls: p[1], clsSrc, scShort: p[3], scSrc, level: parseInt(p[5] || "0", 10), source: p[6] || scSrc };
  }

  function findClassFeature(data, uid) {
    const u = parseClassFeatureUid(uid);
    return (data.classFeature || []).find((f) => lc(f.name) === lc(u.name) && lc(f.className) === lc(u.cls) && lc(f.classSource) === lc(u.clsSrc)
      && f.level === u.level && lc(f.source) === lc(u.source)) || null;
  }

  function findSubclassFeature(data, uid) {
    const u = parseSubclassFeatureUid(uid);
    return (data.subclassFeature || []).find((f) => lc(f.name) === lc(u.name) && lc(f.className) === lc(u.cls) && lc(f.classSource) === lc(u.clsSrc)
      && lc(f.subclassShortName) === lc(u.scShort) && lc(f.subclassSource) === lc(u.scSrc) && f.level === u.level && lc(f.source) === lc(u.source)) || null;
  }

  function expandRefs(entries, data, depth = 0) {
    if (depth > 6) return entries;
    if (Array.isArray(entries)) return entries.map((e) => expandRefs(e, data, depth));
    if (entries && typeof entries === "object") {
      if (entries.type === "refClassFeature" || entries.type === "refSubclassFeature") {
        const isSub = entries.type === "refSubclassFeature";
        const uid = isSub ? entries.subclassFeature : entries.classFeature;
        const f = isSub ? findSubclassFeature(data, uid || "") : findClassFeature(data, uid || "");
        if (f) return { type: "entries", name: f.name, entries: expandRefs(f.entries || [], data, depth + 1) };
        return { type: "entries", name: String(uid || "").split("|")[0], entries: [] };
      }
      return Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, expandRefs(v, data, depth)]));
    }
    return entries;
  }

  const SC_KEEP = ["name", "shortName", "source", "className", "classSource", "spellcastingAbility", "casterProgression",
    "cantripProgression", "preparedSpellsProgression", "spellsKnownProgression", "edition", "additionalSpells"];

  function subclassPayload(data, sc) {
    const features = [];
    for (const ref of sc.subclassFeatures || []) {
      const f = findSubclassFeature(data, typeof ref === "string" ? ref : ref.subclassFeature || "");
      if (f) features.push({ name: f.name, level: f.level || 0, source: f.source, entries: expandRefs(f.entries || [], data) });
    }
    const out = {};
    SC_KEEP.forEach((k) => { if (k in sc) out[k] = sc[k]; });
    out.features = features;
    return out;
  }

  const CLS_KEEP = ["name", "source", "edition", "hd", "proficiency", "startingProficiencies", "multiclassing",
    "spellcastingAbility", "casterProgression", "cantripProgression", "preparedSpellsProgression",
    "spellsKnownProgression", "subclassTitle", "primaryAbility"];

  async function resolveClass(name, source, extra) {
    const data = await classFile(name);
    const cls = findEntity(data.class, name, source);
    if (!cls) throw notFound("class ", name, source);
    const features = [];
    for (const ref of cls.classFeatures || []) {
      const f = findClassFeature(data, typeof ref === "string" ? ref : ref.classFeature || "");
      if (f) features.push({ name: f.name, level: f.level || 0, source: f.source, entries: expandRefs(f.entries || [], data),
        gainSubclassFeature: !!(typeof ref === "object" && ref.gainSubclassFeature) });
    }
    const ofClass = (sc) => lc(sc.className) === lc(cls.name) && lc(sc.classSource) === lc(cls.source);
    const subclasses = (data.subclass || []).filter(ofClass).map((sc) => ({ name: sc.name, shortName: sc.shortName || sc.name, source: sc.source }));

    let selected = null;
    for (const part of extra || []) {
      if (!part.startsWith("state:")) continue;
      for (const kv of part.slice(6).split("~")) {
        const [key, val] = kv.split("=");
        if (!key.startsWith("sub_") || val !== "b1") continue;
        const bits = key.split("_").map(unq);
        if (bits.length < 3) continue;
        const scShort = bits.slice(1, -1).join("_"), scSrc = bits[bits.length - 1];
        const sc = (data.subclass || []).find((s) => lc(s.shortName || s.name) === lc(scShort) && lc(s.source) === lc(scSrc) && ofClass(s));
        if (sc) selected = subclassPayload(data, sc);
      }
    }
    const entry = {};
    CLS_KEEP.forEach((k) => { if (k in cls) entry[k] = cls[k]; });
    entry.startingProficiencies = expandRefs(entry.startingProficiencies || {}, data);
    return { kind: "class", entry, features, subclasses, subclass: selected };
  }

  async function subclass(className, classSource, shortName, source) {
    const data = await classFile(className);
    const sc = (data.subclass || []).find((s) => lc(s.shortName || s.name) === lc(shortName) && lc(s.source) === lc(source)
      && lc(s.className) === lc(className) && lc(s.classSource) === lc(classSource));
    if (!sc) throw new ResolveError(`Couldn't find subclass "${shortName}" (${source}).`);
    return { kind: "subclass", entry: subclassPayload(data, sc) };
  }

  const PAGES = {
    "spells.html": resolveSpell,
    "items.html": resolveItem,
    "races.html": resolveRace,
    "classes.html": resolveClass,
    "backgrounds.html": simple("backgrounds.json", "background", "background"),
    "feats.html": simple("feats.json", "feat", "feat"),
    "optionalfeatures.html": simple("optionalfeatures.json", "optionalfeature", "optionalfeature"),
    "rewards.html": simple("rewards.json", "reward", "reward"),
    "charcreationoptions.html": simple("charcreationoptions.json", "charoption", "charoption"),
    "bestiary.html": resolveMonster,
  };

  async function resolve({ url, page, name, source }) {
    let extra = [];
    if (url) ({ page, name, source, extra } = parseUrl(url));
    if (!PAGES[page]) {
      const supported = Object.keys(PAGES).map((p) => p.replace(".html", "")).sort().join(", ");
      throw new ResolveError(`Links from the "${page}" page can't be added to a sheet. Supported pages: ${supported}.`);
    }
    const result = await PAGES[page](name, source || "", extra);
    result.page = page;
    result.url = url || `https://5e.tools/${page}#${encodeURIComponent(lc(name))}_${lc(source)}`;
    return result;
  }

  // ---------------------------------------------------------------- spell lists

  async function spellFile(source) {
    const index = await fetchData("spells/index.json");
    const hit = Object.entries(index).find(([src]) => lc(src) === lc(source));
    if (!hit) return [];
    return (await fetchData(`spells/${hit[1]}`)).spell || [];
  }

  // All spells on a class's list. Each result: { spell, via } where via is
  // "class", "expanded" (optional list from another book) or a subclass name.
  // className null = every spell.
  async function spellsForClass({ className, classSource, subclass }) {
    const lookup = await fetchData("generated/gendata-spell-source-lookup.json");
    const index = await fetchData("spells/index.json");
    const wanted = new Map(); // "source|name" -> via
    const cn = lc(className), cs = lc(classSource);
    const has = (obj, src, name) => Object.entries(obj || {}).some(([s, classes]) => lc(s) === src
      && Object.keys(classes || {}).some((c) => lc(c) === name));
    for (const [spellSrc, spells] of Object.entries(lookup)) {
      for (const [spellName, info] of Object.entries(spells)) {
        const key = `${spellSrc}|${spellName}`;
        if (!className) { wanted.set(key, "class"); continue; }
        if (has(info.class, cs, cn)) { wanted.set(key, "class"); continue; }
        if (subclass) {
          const sc = Object.entries(info.subclass || {}).find(([s]) => lc(s) === cs);
          const byClass = sc && Object.entries(sc[1]).find(([c]) => lc(c) === cn);
          const bySrc = byClass && Object.entries(byClass[1]).find(([s]) => lc(s) === lc(subclass.source));
          const hit = bySrc && Object.entries(bySrc[1]).find(([short]) => lc(short) === lc(subclass.shortName));
          if (hit) { wanted.set(key, hit[1].name || subclass.shortName); continue; }
        }
        if (has(info.classVariant, cs, cn)) wanted.set(key, "expanded");
      }
    }
    const sources = new Set([...wanted.keys()].map((k) => k.split("|")[0]));
    const files = await Promise.all(Object.keys(index).filter((s) => sources.has(lc(s))).map((s) => spellFile(s)));
    const out = [];
    for (const list of files) {
      for (const sp of list) {
        const via = wanted.get(`${lc(sp.source)}|${lc(sp.name)}`);
        if (via) out.push({ spell: sp, via });
      }
    }
    out.sort((a, b) => (a.spell.level - b.spell.level) || a.spell.name.localeCompare(b.spell.name));
    return out;
  }

  // Link to a filtered spell list on 5e.tools, e.g. level 1 Sorcerer spells.
  function spellListUrl(className, level) {
    const parts = ["blankhash"];
    if (level != null) parts.push(`flstlevel:${level}=1`);
    if (className) parts.push(`flstclass:${encodeURIComponent(lc(className))}=1`);
    return `https://5e.tools/spells.html#${parts.join(",")}`;
  }

  return { resolve, subclass, clearCache, parseUrl, ResolveError, BASE, spellsForClass, spellListUrl };
})();
