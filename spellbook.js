// "Add spells" browser: shows a class's whole spell list so spells can be added
// and removed with one click. Uses state/save/render/toast from app.js.
"use strict";

const Spellbook = (() => {
  const st = { opt: null, level: "all", q: "", expanded: false, list: null, error: null, loadingKey: null, open: new Set() };
  let dlg = null;
  const esc = R.esc;
  const spellKey = (s) => `${s.name}|${s.source}`;
  const poolKey = (s) => `${s.name}|${s.source}`.toLowerCase();
  let filling = false;

  const OTHER_LISTS = ["Artificer", "Bard", "Cleric", "Druid", "Paladin", "Ranger", "Sorcerer", "Warlock", "Wizard"];

  function listOptions() {
    const c = state.char;
    const d = Rules.derive(c);
    const modern = c.classes.length ? c.classes.some((k) => k.edition === "one") : true;
    const opts = d.sc.casters.map((k, i) => ({
      id: `caster-${i}`,
      label: k.listClass && !k.name.startsWith(k.listClass) ? `${k.name}, ${k.listClass} list` : k.name,
      className: k.listClass, classSource: k.listSource, subclass: k.subclass, caster: k,
    }));
    const others = OTHER_LISTS.filter((n) => !opts.some((o) => o.className === n)).map((n) => ({
      id: `list-${n}`, label: `${n} list`, className: n,
      classSource: n === "Artificer" ? (modern ? "EFA" : "TCE") : (modern ? "XPHB" : "PHB"),
    }));
    const n = (c.spellPool || []).length;
    const custom = { id: "custom", label: `My own list (${n} spell${n === 1 ? "" : "s"})`, className: null, custom: true };
    return { mine: opts, others, any: { id: "any", label: "Every spell", className: null }, custom, d };
  }

  function findOpt(id) {
    const { mine, others, any, custom } = listOptions();
    return mine.concat(others, [any, custom]).find((o) => o.id === id);
  }

  function build() {
    dlg = document.createElement("dialog");
    dlg.className = "sb-dialog";
    dlg.setAttribute("aria-labelledby", "sbTitle");
    dlg.innerHTML = `
      <div class="sb-head">
        <h2 id="sbTitle">Add spells</h2>
        <button class="icon-btn sb-close" data-sb="close" aria-label="Close">×</button>
      </div>
      <div class="sb-controls">
        <label class="sb-field">Spell list <select id="sbList"></select></label>
        <label class="sb-field sb-search">Search <input type="search" id="sbSearch" placeholder="Spell name" autocomplete="off"></label>
        <div class="sb-levels" role="group" aria-label="Spell level" id="sbLevels"></div>
        <label class="note sb-expanded"><input type="checkbox" id="sbExpanded"> Include optional spells from other books</label>
      </div>
      <div class="sb-paste" id="sbPasteBox" hidden>
        <label for="sbPaste">Paste 5e.tools links to the spells your character can choose from</label>
        <textarea id="sbPaste" rows="3" placeholder="https://5e.tools/spells.html#fireball_xphb" spellcheck="false"></textarea>
        <div class="sb-paste-row">
          <button class="btn" data-sb="paste" id="sbPasteBtn">Add to my list</button>
          <span class="note">Paste as many links as you like, separated by spaces or new lines. The spells are saved with this character, so this list keeps working when the class lists can't be downloaded.</span>
        </div>
      </div>
      <div class="sb-body" id="sbBody" tabindex="-1"></div>
      <div class="sb-foot">
        <span class="note" id="sbCount"></span>
        <button class="small-btn" data-sb="saveall" id="sbSaveAll" hidden>Save shown spells to my own list</button>
        <a class="small-btn" id="sbOpen5e" target="_blank" rel="noopener" style="text-decoration:none">Open this list on 5e.tools</a>
        <button class="btn btn-primary" data-sb="close">Done</button>
      </div>`;
    document.body.appendChild(dlg);

    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) { dlg.close(); return; } // backdrop
      const el = e.target.closest("[data-sb]");
      if (!el) return;
      const act = el.dataset.sb;
      if (act === "close") dlg.close();
      else if (act === "level") { st.level = el.dataset.level; renderLevels(); renderBody(); }
      else if (act === "toggle") toggleSpell(el.dataset.key);
      else if (act === "expand") { const k = el.dataset.key; st.open.has(k) ? st.open.delete(k) : st.open.add(k); renderBody(); }
      else if (act === "paste") addLinks();
      else if (act === "retry") load();
      else if (act === "use-custom") switchTo("custom");
      else if (act === "unpool") unpool(el.dataset.key);
      else if (act === "fill") fillStubs(true);
      else if (act === "saveall") saveShown();
    });
    dlg.querySelector("#sbList").addEventListener("change", (e) => { st.opt = findOpt(e.target.value); st.open.clear(); load(); });
    dlg.querySelector("#sbSearch").addEventListener("input", (e) => { st.q = e.target.value; renderBody(); });
    dlg.querySelector("#sbExpanded").addEventListener("change", (e) => { st.expanded = e.target.checked; renderBody(); });
  }

  function renderSelect() {
    const { mine, others, any, custom } = listOptions();
    const opt = (o) => `<option value="${esc(o.id)}" ${st.opt && st.opt.id === o.id ? "selected" : ""}>${esc(o.label)}</option>`;
    dlg.querySelector("#sbList").innerHTML =
      (mine.length ? `<optgroup label="Your spellcasting">${mine.map(opt).join("")}</optgroup>` : "") +
      `<optgroup label="Saved with this character">${opt(custom)}</optgroup>` +
      `<optgroup label="Other class lists">${others.map(opt).join("")}</optgroup>` +
      `<optgroup label="Everything">${opt(any)}</optgroup>`;
  }

  function maxLevel() {
    const d = Rules.derive(state.char);
    return st.opt && st.opt.caster ? st.opt.caster.maxLevel : d.sc.maxLevel;
  }

  function renderLevels() {
    const max = maxLevel();
    const levels = ["all", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];
    dlg.querySelector("#sbLevels").innerHTML = levels.map((l) => {
      const label = l === "all" ? "All levels" : l === "0" ? "Cantrips" : l;
      const beyond = l !== "all" && l !== "0" && Number(l) > max;
      return `<button class="sb-chip ${beyond ? "beyond" : ""}" data-sb="level" data-level="${l}" aria-pressed="${st.level === l}" ${beyond ? `title="You don't have level ${l} spell slots yet"` : ""}>${label}</button>`;
    }).join("");
    const link = dlg.querySelector("#sbOpen5e");
    link.href = Data.spellListUrl(st.opt && st.opt.className, st.level === "all" ? null : Number(st.level));
  }

  function switchTo(id) {
    st.opt = findOpt(id);
    st.open.clear();
    renderSelect();
    load();
  }

  function customList() {
    const pool = state.char.spellPool || [];
    return pool.map((spell) => ({ spell, via: "class" }))
      .sort((a, b) => (a.spell.stub ? 10 : a.spell.level) - (b.spell.stub ? 10 : b.spell.level) || a.spell.name.localeCompare(b.spell.name));
  }

  async function load() {
    const o = st.opt;
    const key = o.custom ? "custom" : `${o.className}|${o.classSource}|${o.subclass ? o.subclass.shortName : ""}`;
    st.loadingKey = key; st.list = null; st.error = null;
    if (o.custom) {
      st.list = customList();
      renderLevels(); renderBody();
      if (st.list.some(({ spell }) => spell.stub)) fillStubs(false);
      return;
    }
    renderLevels(); renderBody();
    try {
      const list = await Data.spellsForClass({ className: o.className, classSource: o.classSource, subclass: o.subclass });
      if (st.loadingKey !== key) return;
      st.list = list;
    } catch (e) {
      if (st.loadingKey !== key) return;
      st.error = e.message;
    }
    renderBody();
  }

  function filtered() {
    const q = st.q.trim().toLowerCase();
    return (st.list || []).filter(({ spell, via }) => (st.expanded || via !== "expanded")
      && (st.level === "all" || String(spell.level) === st.level)
      && (!q || spell.name.toLowerCase().includes(q)));
  }

  function renderBody() {
    const body = dlg.querySelector("#sbBody");
    const count = dlg.querySelector("#sbCount");
    const c = state.char;
    const custom = !!(st.opt && st.opt.custom);
    dlg.querySelector("#sbPasteBox").hidden = !(custom || st.error);
    dlg.querySelector("#sbSaveAll").hidden = custom || !st.list || !st.list.length;
    if (st.error) {
      const n = (c.spellPool || []).length;
      body.innerHTML = `<p class="empty"><b>This spell list couldn't be loaded.</b> ${esc(st.error)}</p>
        <p class="empty">You can still build the list yourself: paste 5e.tools links to the spells your character can choose from in the box above.</p>
        <p class="sb-actions"><button class="small-btn" data-sb="retry">Try again</button>${n ? `<button class="small-btn" data-sb="use-custom">Use my own list (${n})</button>` : ""}</p>`;
      count.textContent = "";
      return;
    }
    if (!st.list) { body.innerHTML = `<p class="empty">Loading the spell list…</p>`; count.textContent = ""; return; }
    if (custom && !st.list.length) {
      body.innerHTML = `<p class="empty">Your own list is empty. Find each spell your character can choose from on 5e.tools, copy its address, and paste the links in the box above.</p>`;
      count.textContent = "";
      return;
    }
    const rows = filtered();
    const stubCount = custom ? st.list.filter(({ spell }) => spell.stub).length : 0;
    const onSheet = new Set(c.spells.map(spellKey));
    const max = maxLevel();
    let html = "", lastLevel = null;
    for (const { spell, via } of rows) {
      const lvl = spell.stub ? "stub" : spell.level;
      if (lvl !== lastLevel) {
        lastLevel = lvl;
        const beyond = !spell.stub && spell.level > max && spell.level > 0;
        html += spell.stub
          ? `<h3 class="sb-level beyond">Details not downloaded yet<span class="note"> ${filling ? "downloading…" : `<button class="link-btn" data-sb="fill">Try again</button>`}</span></h3>`
          : `<h3 class="sb-level ${beyond ? "beyond" : ""}">${spell.level ? `Level ${spell.level}` : "Cantrips"}${beyond ? `<span class="note"> no slots of this level yet</span>` : ""}</h3>`;
      }
      const k = spellKey(spell);
      const unpoolBtn = custom ? `<button class="link-btn sb-unpool" data-sb="unpool" data-key="${esc(k)}" aria-label="Remove ${esc(spell.name)} from my own list">Remove from list</button>` : "";
      if (spell.stub) {
        html += `<div class="sb-row stub">
          <button class="sb-toggle" disabled title="Spell details haven't been downloaded yet">Add</button>
          <a class="sb-name" href="${esc(spell.url)}" target="_blank" rel="noopener">${esc(spell.name)}</a>
          <span class="sb-meta">Saved as a link. Details download when the data servers can be reached.</span>
          <span class="sb-via">${unpoolBtn}</span>
          <span class="sb-src">${esc(spell.source)}</span>
        </div>`;
        continue;
      }
      const on = onSheet.has(k);
      const open = st.open.has(k);
      const tags = `${Rules.isConc(spell) ? '<span class="tag" title="Concentration">C</span>' : ""}${Rules.isRitual(spell) ? '<span class="tag" title="Ritual">R</span>' : ""}`;
      const viaTxt = via === "class" ? "" : via === "expanded" ? "optional" : via;
      html += `<div class="sb-row ${on ? "on" : ""}">
        <button class="sb-toggle" data-sb="toggle" data-key="${esc(k)}" aria-pressed="${on}" aria-label="${on ? "Remove" : "Add"} ${esc(spell.name)}">${on ? "✓ Added" : "Add"}</button>
        <button class="sb-name" data-sb="expand" data-key="${esc(k)}" aria-expanded="${open}">${esc(spell.name)}${tags}</button>
        <span class="sb-meta">${esc(Rules.SCHOOLS[spell.school] || "")}, ${esc(Rules.spellTime(spell, true))}, ${esc(Rules.spellRange(spell))}</span>
        <span class="sb-via">${custom ? unpoolBtn : esc(viaTxt)}</span>
        <span class="sb-src">${esc(spell.source)}</span>
      </div>`;
      if (open) {
        html += `<div class="sb-detail rt">
          <p class="feat-meta" style="font-style:italic">${esc(Rules.spellLevelSchool(spell))}</p>
          <div class="spell-facts"><div><b>Casting time</b>${esc(Rules.spellTime(spell))}</div><div><b>Range</b>${esc(Rules.spellRange(spell))}</div>
          <div><b>Components</b>${esc(Rules.spellComponents(spell))}</div><div><b>Duration</b>${esc(Rules.spellDuration(spell))}</div></div>
          ${R.entries(spell.entries)}${R.entries(spell.entriesHigherLevel)}
        </div>`;
      }
    }
    if (!rows.length) html = `<p class="empty">No spells match${st.q ? ` “${esc(st.q)}”` : ""}${st.level !== "all" ? ` at ${st.level === "0" ? "cantrip level" : `level ${st.level}`}` : ""}.</p>`;
    const scroll = body.scrollTop;
    body.innerHTML = html;
    body.scrollTop = scroll;

    const cantrips = c.spells.filter((s) => !s.level).length;
    const leveled = c.spells.length - cantrips;
    const k = st.opt && st.opt.caster;
    const limits = k ? [k.cantrips != null && `${k.cantrips} cantrips`, k.prepared != null && `${k.prepared} prepared`, k.known != null && `${k.known} known`].filter(Boolean).join(", ") : "";
    count.textContent = `${rows.length} shown${stubCount ? ` (${stubCount} without details)` : ""}. On your sheet: ${cantrips} cantrip${cantrips === 1 ? "" : "s"}, ${leveled} spell${leveled === 1 ? "" : "s"} of level 1+${limits ? ` (${k.name} gets ${limits})` : ""}.`;
  }

  function toggleSpell(key) {
    const c = state.char;
    const hit = (st.list || []).find(({ spell }) => spellKey(spell) === key);
    if (!hit || hit.spell.stub) return;
    const sp = hit.spell;
    const existing = c.spells.find((s) => spellKey(s) === key);
    if (existing) c.spells = c.spells.filter((s) => s !== existing);
    else c.spells.push(Rules.normalizeSpell(sp, sp.url || R.toUrl("spells.html", sp.name, sp.source)));
    save();
    render();
    renderBody();
  }

  // ------------------------------------------------------------ own list ("spellPool")

  function poolSpell(e, url) {
    const s = Rules.normalizeSpell(e, url);
    delete s.uid; delete s.prepared;
    return s;
  }

  // Adds or upgrades a spell in the pool. Returns "added", "upgraded" or "dupe".
  function putInPool(sp) {
    const c = state.char;
    c.spellPool = c.spellPool || [];
    const i = c.spellPool.findIndex((s) => poolKey(s) === poolKey(sp));
    if (i < 0) { c.spellPool.push(sp); return "added"; }
    if (c.spellPool[i].stub && !sp.stub) { c.spellPool[i] = sp; return "upgraded"; }
    return "dupe";
  }

  function refreshCustom() {
    renderSelect();
    if (st.opt && st.opt.custom) { st.opt = findOpt("custom"); st.list = customList(); }
    renderBody();
  }

  async function addLinks() {
    const ta = dlg.querySelector("#sbPaste");
    const btn = dlg.querySelector("#sbPasteBtn");
    const urls = [...new Set((ta.value.match(LINK_RE) || []).map((u) => u.replace(/[.,;)]+$/, "")))];
    if (!urls.length) { toast("No 5e.tools links found. A spell link looks like https://5e.tools/spells.html#fireball_xphb", true); return; }
    btn.disabled = true;
    let added = 0, dupes = 0, stubs = 0;
    const problems = [];
    for (const [i, url] of urls.entries()) {
      btn.textContent = `Adding ${i + 1} of ${urls.length}…`;
      let p;
      try { p = Data.parseUrl(url); } catch (e) { problems.push(e.message); continue; }
      if (p.page !== "spells.html") { problems.push(`Not a spell link: ${url}`); continue; }
      let sp;
      try {
        const r = await Data.resolve({ url });
        sp = poolSpell(r.entry, r.url);
      } catch (e) {
        if (!e.download) { problems.push(e.message); continue; }
        // Data servers unreachable: keep the link now, download details later.
        sp = { name: Rules.titleCase(p.name), source: p.source.toUpperCase(), url, stub: true };
        stubs++;
      }
      const res = putInPool(sp);
      if (res === "dupe") dupes++; else added++;
    }
    btn.disabled = false;
    btn.textContent = "Add to my list";
    if (added) {
      save();
      ta.value = "";
      if (!(st.opt && st.opt.custom)) { switchTo("custom"); } else refreshCustom();
    }
    const parts = [];
    if (added) parts.push(`Added ${added} spell${added === 1 ? "" : "s"} to your own list.`);
    if (stubs) parts.push(`${stubs} saved as links only; their details will download when the data servers can be reached.`);
    if (dupes) parts.push(`${dupes} already on the list.`);
    if (problems.length) parts.push(`${problems.length} skipped: ${problems.slice(0, 2).join(" ")}${problems.length > 2 ? " …" : ""}`);
    toast(parts.join(" ") || "Nothing was added.", !added);
  }

  // Try to download details for spells saved as links only.
  async function fillStubs(announce) {
    if (filling) return;
    const stubs = (state.char.spellPool || []).filter((s) => s.stub);
    if (!stubs.length) return;
    filling = true;
    if (st.opt && st.opt.custom) renderBody();
    let done = 0, err = null;
    for (const s of stubs) {
      try {
        const r = await Data.resolve({ url: s.url });
        putInPool(poolSpell(r.entry, r.url));
        done++;
      } catch (e) {
        if (e.download) { err = e; break; }
        // Bad link: leave it on the list so the user can see and remove it.
      }
    }
    filling = false;
    if (done) save();
    if (dlg.open) refreshCustom();
    if (announce) toast(err ? err.message : done ? `Downloaded details for ${done} spell${done === 1 ? "" : "s"}.` : "No details could be found for these links.", !!err);
  }

  function unpool(key) {
    const c = state.char;
    c.spellPool = (c.spellPool || []).filter((s) => spellKey(s) !== key);
    save();
    refreshCustom();
  }

  function saveShown() {
    const rows = filtered();
    let added = 0;
    for (const { spell } of rows) {
      if (putInPool(poolSpell(spell, R.toUrl("spells.html", spell.name, spell.source))) !== "dupe") added++;
    }
    if (added) { save(); renderSelect(); }
    toast(added ? `Saved ${added} spell${added === 1 ? "" : "s"} to your own list. That list works even when the data servers can't be reached.` : "Those spells are already on your own list.");
  }

  function open(opts = {}) {
    if (!state.char) return;
    if (!dlg) build();
    const { mine, others, custom } = listOptions();
    const idx = opts.casterIdx != null ? opts.casterIdx : 0;
    const hasPool = (state.char.spellPool || []).length > 0;
    st.opt = mine[idx] || mine[0] || (hasPool ? custom : others.find((o) => o.className === "Wizard"));
    st.level = opts.level != null ? String(opts.level) : "all";
    st.q = "";
    st.open.clear();
    dlg.querySelector("#sbSearch").value = "";
    dlg.querySelector("#sbExpanded").checked = st.expanded;
    renderSelect();
    dlg.showModal();
    dlg.querySelector("#sbSearch").focus();
    load();
  }

  return { open };
})();
