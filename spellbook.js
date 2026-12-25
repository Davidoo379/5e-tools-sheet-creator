// "Add spells" browser: shows a class's whole spell list so spells can be added
// and removed with one click. Uses state/save/render/toast from app.js.
"use strict";

const Spellbook = (() => {
  const st = { opt: null, level: "all", q: "", expanded: false, list: null, error: null, loadingKey: null, open: new Set() };
  let dlg = null;
  const esc = R.esc;
  const spellKey = (s) => `${s.name}|${s.source}`;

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
    return { mine: opts, others, any: { id: "any", label: "Every spell", className: null }, d };
  }

  function findOpt(id) {
    const { mine, others, any } = listOptions();
    return mine.concat(others, [any]).find((o) => o.id === id);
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
      <div class="sb-body" id="sbBody" tabindex="-1"></div>
      <div class="sb-foot">
        <span class="note" id="sbCount"></span>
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
    });
    dlg.querySelector("#sbList").addEventListener("change", (e) => { st.opt = findOpt(e.target.value); st.open.clear(); load(); });
    dlg.querySelector("#sbSearch").addEventListener("input", (e) => { st.q = e.target.value; renderBody(); });
    dlg.querySelector("#sbExpanded").addEventListener("change", (e) => { st.expanded = e.target.checked; renderBody(); });
  }

  function renderSelect() {
    const { mine, others, any } = listOptions();
    const opt = (o) => `<option value="${esc(o.id)}" ${st.opt && st.opt.id === o.id ? "selected" : ""}>${esc(o.label)}</option>`;
    dlg.querySelector("#sbList").innerHTML =
      (mine.length ? `<optgroup label="Your spellcasting">${mine.map(opt).join("")}</optgroup>` : "") +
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

  async function load() {
    const o = st.opt;
    const key = `${o.className}|${o.classSource}|${o.subclass ? o.subclass.shortName : ""}`;
    st.loadingKey = key; st.list = null; st.error = null;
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
    if (st.error) { body.innerHTML = `<p class="empty">${esc(st.error)}</p>`; count.textContent = ""; return; }
    if (!st.list) { body.innerHTML = `<p class="empty">Loading the spell list…</p>`; count.textContent = ""; return; }
    const rows = filtered();
    const onSheet = new Set(c.spells.map(spellKey));
    const max = maxLevel();
    let html = "", lastLevel = null;
    for (const { spell, via } of rows) {
      if (spell.level !== lastLevel) {
        lastLevel = spell.level;
        const beyond = spell.level > max && spell.level > 0;
        html += `<h3 class="sb-level ${beyond ? "beyond" : ""}">${spell.level ? `Level ${spell.level}` : "Cantrips"}${beyond ? `<span class="note"> no slots of this level yet</span>` : ""}</h3>`;
      }
      const k = spellKey(spell);
      const on = onSheet.has(k);
      const open = st.open.has(k);
      const tags = `${Rules.isConc(spell) ? '<span class="tag" title="Concentration">C</span>' : ""}${Rules.isRitual(spell) ? '<span class="tag" title="Ritual">R</span>' : ""}`;
      const viaTxt = via === "class" ? "" : via === "expanded" ? "optional" : via;
      html += `<div class="sb-row ${on ? "on" : ""}">
        <button class="sb-toggle" data-sb="toggle" data-key="${esc(k)}" aria-pressed="${on}" aria-label="${on ? "Remove" : "Add"} ${esc(spell.name)}">${on ? "✓ Added" : "Add"}</button>
        <button class="sb-name" data-sb="expand" data-key="${esc(k)}" aria-expanded="${open}">${esc(spell.name)}${tags}</button>
        <span class="sb-meta">${esc(Rules.SCHOOLS[spell.school] || "")}, ${esc(Rules.spellTime(spell, true))}, ${esc(Rules.spellRange(spell))}</span>
        <span class="sb-via">${esc(viaTxt)}</span>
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
    count.textContent = `${rows.length} shown. On your sheet: ${cantrips} cantrip${cantrips === 1 ? "" : "s"}, ${leveled} spell${leveled === 1 ? "" : "s"} of level 1+${limits ? ` (${k.name} gets ${limits})` : ""}.`;
  }

  function toggleSpell(key) {
    const c = state.char;
    const hit = (st.list || []).find(({ spell }) => spellKey(spell) === key);
    if (!hit) return;
    const sp = hit.spell;
    const existing = c.spells.find((s) => spellKey(s) === key);
    if (existing) c.spells = c.spells.filter((s) => s !== existing);
    else c.spells.push(Rules.normalizeSpell(sp, R.toUrl("spells.html", sp.name, sp.source)));
    save();
    render();
    renderBody();
  }

  function open(opts = {}) {
    if (!state.char) return;
    if (!dlg) build();
    const { mine, others } = listOptions();
    const idx = opts.casterIdx != null ? opts.casterIdx : 0;
    st.opt = mine[idx] || mine[0] || others.find((o) => o.className === "Wizard");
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
