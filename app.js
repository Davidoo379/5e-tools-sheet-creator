// UI: rendering, editing, importing, saving.
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const esc = R.esc;
const app = $("#app");
const state = { list: [], char: null, tab: "features", open: new Set(), showFuture: false, printing: false, loaded: false };
const sgn = (n) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);
const fmtLb = (n) => `${Math.round(n * 100) / 100} lb`;

// ------------------------------------------------------------------ API

// Characters: see store.js. 5e.tools links: see data.js.

function migrate(c) {
  const d = Rules.newCharacter();
  for (const k of Object.keys(d)) if (c[k] === undefined) c[k] = d[k];
  for (const k of Object.keys(d.notes)) if (c.notes[k] === undefined) c.notes[k] = "";
  for (const k of Object.keys(d.hp)) if (c.hp[k] === undefined) c.hp[k] = d.hp[k];
  for (const a of Rules.ABILS) if (!c.abilities[a]) c.abilities[a] = { base: 10, bonus: 0 };
  c.inventory.forEach((i) => { if (i.charges === undefined) Object.assign(i, { charges: 0, chargesUsed: 0, recharge: "", rechargeAmount: "" }); });
  return c;
}

async function refreshList() { state.list = await Store.list(); renderPicker(); }

async function loadChar(id) {
  const c = await Store.get(id);
  state.char = migrate(c);
  state.open.clear();
  localStorage.setItem("5e-sheet:lastChar", id);
  renderPicker();
  render();
}

async function newChar(base) {
  const c = base ? migrate(base) : Rules.newCharacter();
  delete c.id;
  const saved = await Store.create(c);
  await refreshList();
  await loadChar(saved.id);
  state.tab = "features";
  render();
  return saved;
}

let saveTimer = null;
function save() {
  const c = state.char;
  if (!c) return;
  const entry = state.list.find((x) => x.id === c.id);
  if (entry) {
    entry.name = c.name || "Unnamed character";
    entry.summary = c.classes.map((k) => `${k.name} ${k.level}`).join(" / ");
    const opt = $(`#charSelect option[value="${CSS.escape(c.id)}"]`);
    if (opt) opt.textContent = pickerLabel(entry);
  }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    Store.update(c)
      .catch((e) => toast(`Couldn't save: ${e.message}${Store.mode === "server" ? " Is the local server still running?" : ""}`, true));
  }, 350);
}

// ------------------------------------------------------------------ toasts

function toast(msg, isError, ms) {
  const el = document.createElement("div");
  el.className = `toast${isError ? " error" : ""}`;
  el.textContent = msg;
  $("#toasts").appendChild(el);
  setTimeout(() => { el.classList.add("leaving"); setTimeout(() => el.remove(), 350); }, ms || (isError ? 8000 : 4000));
}

// ------------------------------------------------------------------ importing

const LINK_RE = /(?:https?:\/\/)?(?:[\w-]+\.)*5e\.tools\/[^\s"'<>]+|https?:\/\/[^\s"'<>]+?\.html#[^\s"'<>]+/g;

async function importLinks(text) {
  const urls = [...new Set((String(text || "").match(LINK_RE) || []).map((u) => u.replace(/[.,;)]+$/, "")))];
  if (!urls.length) {
    toast("No 5e.tools link found. Copy a link like https://5e.tools/spells.html#fireball_xphb from your browser's address bar.", true);
    return false;
  }
  if (!state.char) await newChar();
  const btn = $("#importBtn");
  btn.disabled = true;
  btn.textContent = "Adding…";
  const c = state.char;
  const done = [], errors = [];
  let tab = null;
  for (const url of urls) {
    try {
      const r = await Data.resolve({ url });
      const res = Rules.applyImport(c, r);
      done.push(res.message);
      tab = res.tab || tab;
      for (const fu of res.followUps || []) {
        try {
          const r2 = await Data.resolve({ page: fu.page, name: fu.name, source: fu.source });
          r2._from = fu.from;
          done.push(Rules.applyImport(c, r2, fu.note).message);
        } catch (e) { errors.push(`${fu.name}: ${e.message}`); }
      }
    } catch (e) {
      errors.push(`${url.replace(/^https?:\/\//, "")}: ${e.message}`);
    }
  }
  btn.disabled = false;
  btn.textContent = "Add to sheet";
  if (tab) state.tab = tab;
  save();
  render();
  if (done.length) toast(done.length > 3 ? `Added ${done.length} entries to ${c.name || "your sheet"}.` : done.join(" · "));
  errors.forEach((e) => toast(e, true));
  return errors.length === 0;
}

// ------------------------------------------------------------------ binding helpers

function getRef(path) {
  const segs = path.split(".");
  let o = state.char;
  for (let i = 0; i < segs.length - 1; i++) {
    const s = segs[i];
    o = s.startsWith("#") ? (o || []).find((x) => x.uid === s.slice(1)) : o[s];
    if (o == null) return [null, null];
  }
  return [o, segs[segs.length - 1]];
}

function readInput(el) {
  const t = el.dataset.type;
  if (t === "bool") return el.checked;
  if (t === "int") { const n = parseInt(el.value, 10); return isNaN(n) ? 0 : n; }
  if (t === "nullint") { if (el.value.trim() === "") return null; const n = parseInt(el.value, 10); return isNaN(n) ? null : n; }
  if (t === "num") { const n = parseFloat(el.value); return isNaN(n) ? 0 : n; }
  return el.value;
}

function setFromInput(el) {
  const [o, k] = getRef(el.dataset.bind);
  if (!o) return;
  let v = readInput(el);
  if (el.dataset.min != null && typeof v === "number") v = Math.max(Number(el.dataset.min), v);
  if (el.dataset.max != null && typeof v === "number") v = Math.min(Number(el.dataset.max), v);
  o[k] = v;
}

const bind = (path, type, extra = "") => {
  const [o, k] = getRef(path);
  const v = o ? o[k] : "";
  if (type === "bool") return `data-bind="${esc(path)}" data-type="bool" ${v ? "checked" : ""} ${extra}`;
  return `data-bind="${esc(path)}" ${type ? `data-type="${type}"` : ""} value="${esc(v == null ? "" : v)}" ${extra}`;
};

// ------------------------------------------------------------------ rendering: top bar

function pickerLabel(x) { return `${x.name || "Unnamed character"}${x.summary ? ` — ${x.summary}` : ""}`; }

function renderPicker() {
  const sel = $("#charSelect");
  if (!state.list.length) { sel.innerHTML = `<option value="">No characters yet</option>`; return; }
  sel.innerHTML = state.list.map((x) => `<option value="${esc(x.id)}" ${state.char && x.id === state.char.id ? "selected" : ""}>${esc(pickerLabel(x))}</option>`).join("");
}

// ------------------------------------------------------------------ rendering: sheet

let renderPending = false, pointerDown = false;
function scheduleRender() {
  if (pointerDown) { renderPending = true; return; }
  requestAnimationFrame(render);
}
document.addEventListener("pointerdown", () => { pointerDown = true; }, true);
document.addEventListener("pointerup", () => {
  pointerDown = false;
  if (renderPending) { renderPending = false; setTimeout(render, 0); }
}, true);

function render() {
  if (!state.loaded) { app.innerHTML = `<p class="loading">Loading…</p>`; return; }
  if (!state.char) { app.innerHTML = welcome(); return; }
  const a = document.activeElement;
  let key = null, s0 = null, s1 = null;
  if (a && app.contains(a)) {
    key = a.dataset.bind || a.dataset.focusKey || null;
    try { s0 = a.selectionStart; s1 = a.selectionEnd; } catch (e) { /* not a text input */ }
  }
  const scrollY = window.scrollY;
  const c = state.char;
  const d = Rules.derive(c);
  app.innerHTML = sheet(c, d);
  if (key) {
    const el = app.querySelector(`[data-bind="${CSS.escape(key)}"]`) || app.querySelector(`[data-focus-key="${CSS.escape(key)}"]`);
    if (el) { el.focus({ preventScroll: true }); try { if (s0 != null) el.setSelectionRange(s0, s1); } catch (e) { /* ignore */ } }
  }
  window.scrollTo(0, scrollY);
}

function welcome() {
  return `<div class="welcome">
    <h1>Build a character from 5e.tools</h1>
    <p>Look up your character's class, species, background, spells and gear on 5e.tools. Copy each page's link and paste it into the bar above. The sheet pulls in the rules text and works out the numbers for you.</p>
    <ol>
      <li>Create a character.</li>
      <li>Paste a class link, such as <code>https://5e.tools/classes.html#fighter_xphb</code></li>
      <li>Add a species, background, feats, spells and items the same way. You can paste several links at once, or drag them onto the page.</li>
    </ol>
    <button class="btn btn-primary" data-action="new-char">New character</button>
    ${Store.mode === "browser" ? `<p class="note" style="margin-top:16px">Your characters are saved in this browser only. Use Export in the top bar to keep a backup or move a character to another device.</p>` : ""}
  </div>`;
}

function sheet(c, d) {
  return `<article class="sheet">
    ${ident(c, d)}
    <div class="grid">
      <aside>${abilityBlock(c, d)}${savesBlock(c, d)}${skillsBlock(c, d)}</aside>
      <section>
        ${combatBlock(c, d)}
        ${statusBlock(c, d)}
        ${trackersBlock(c)}
        ${choicesBlock(d)}
        ${attacksBlock(c, d)}
        ${tabsBlock(c, d)}
      </section>
    </div>
  </article>`;
}

function linkTo(url, text) {
  return url ? `<a class="ref-link" href="${esc(url)}" target="_blank" rel="noopener" title="Open on 5e.tools">${esc(text)}</a>` : esc(text);
}

function ident(c, d) {
  const classes = c.classes.length
    ? c.classes.map((k) => `<span class="class-chip">${linkTo(k.url, k.subclass ? `${k.name} (${k.subclass.shortName || k.subclass.name})` : k.name)}
        <input type="number" min="1" max="20" aria-label="${esc(k.name)} level" ${bind(`classes.#${k.uid}.level`, "int", 'data-min="1" data-max="20"')}>
        <button class="icon-btn" data-action="remove-class" data-uid="${k.uid}" title="Remove ${esc(k.name)}" aria-label="Remove ${esc(k.name)}">×</button></span>`).join("")
    : `<span class="placeholder-text">Paste a class link</span>`;
  const one = (obj, action, hint) => obj
    ? `${linkTo(obj.url, obj.name)}<button class="icon-btn" data-action="${action}" title="Remove ${esc(obj.name)}" aria-label="Remove ${esc(obj.name)}">×</button>`
    : `<span class="placeholder-text">${hint}</span>`;
  return `<header class="ident">
    <div class="ident-name">
      <input ${bind("name")} placeholder="Character name" aria-label="Character name" data-live="1">
      <div class="ident-player">Player <input ${bind("player")} aria-label="Player name" data-live="1"></div>
    </div>
    <div class="ident-fields">
      <div class="field" style="grid-column: span 2"><span class="label">Class and level${d.level ? `, level ${d.level} total` : ""}</span><span class="value">${classes}</span></div>
      <div class="field"><span class="label">Species</span><span class="value">${one(c.species, "remove-species", "Paste a species link")}</span></div>
      <div class="field"><span class="label">Background</span><span class="value">${one(c.background, "remove-background", "Paste a background link")}</span></div>
      <div class="field"><span class="label">Alignment</span><span class="value"><input class="plain" ${bind("alignment")} aria-label="Alignment" data-live="1"></span></div>
      <div class="field"><span class="label">Experience points</span><span class="value"><input class="plain" type="number" min="0" ${bind("xp", "int")} aria-label="Experience points"></span></div>
    </div>
  </header>`;
}

function abilityBlock(c, d) {
  const cells = Rules.ABILS.map((a) => {
    const x = d.ab[a];
    return `<div class="ability">
      <div class="ability-name">${Rules.ABIL_NAMES[a]}</div>
      <div class="ability-mod ${x.mod < 0 ? "neg" : ""}" aria-label="${Rules.ABIL_NAMES[a]} modifier ${sgn(x.mod)}">${sgn(x.mod)}</div>
      <div class="ability-score"><span class="total">${x.total}</span>score</div>
      <div class="ability-inputs">
        <label>base <input type="number" min="1" max="30" ${bind(`abilities.${a}.base`, "int")} aria-label="${Rules.ABIL_NAMES[a]} base score"></label>
        <label>bonus <input type="number" min="-10" max="10" ${bind(`abilities.${a}.bonus`, "int")} aria-label="${Rules.ABIL_NAMES[a]} bonus"></label>
      </div>
      ${x.autoFrom.length ? `<div class="ability-auto">${esc(x.autoFrom.join(", "))}</div>` : ""}
    </div>`;
  }).join("");
  return `<div class="block">
    <div class="abilities">${cells}</div>
    <div class="pill-row">
      <div class="pill"><span class="n">${sgn(d.pb)}</span><span class="l">Proficiency bonus</span></div>
      <div class="pill"><button class="toggle" data-action="inspiration" aria-pressed="${!!c.inspiration}" title="Toggle Heroic Inspiration">${c.inspiration ? "★" : "☆"}</button><span class="l">Inspiration</span></div>
      <div class="pill"><span class="n">${d.passive}</span><span class="l">Passive Perception</span></div>
    </div>
  </div>`;
}

function savesBlock(c, d) {
  return `<div class="block"><h2 class="section-title">Saving throws</h2><ul class="check-list">${Rules.ABILS.map((a) => {
    const s = d.saves[a];
    return `<li><button class="dot" data-level="${s.prof}" data-action="cycle-save" data-abil="${a}" aria-label="${Rules.ABIL_NAMES[a]} save proficiency" title="${s.auto ? "Proficient from your class. " : ""}Click to toggle"></button>
      <span class="num">${sgn(s.value)}</span><span>${Rules.ABIL_NAMES[a]}</span><span></span></li>`;
  }).join("")}</ul></div>`;
}

function skillsBlock(c, d) {
  return `<div class="block"><h2 class="section-title">Skills <span class="aside">click a dot for proficiency, twice for expertise</span></h2><ul class="check-list">${Rules.SKILLS.map(([s, a]) => {
    const k = d.skills[s];
    return `<li><button class="dot" data-level="${k.prof}" data-action="cycle-skill" data-skill="${esc(s)}" aria-label="${esc(Rules.titleCase(s))} proficiency" title="${k.auto ? "Proficient from your species, background or a feat. " : ""}Click to change"></button>
      <span class="num">${sgn(k.value)}</span><span>${esc(Rules.titleCase(s))}</span><span class="abbr">${a.toUpperCase()}</span></li>`;
  }).join("")}</ul>
  <div class="passives"><span>Passive Investigation <b>${d.passiveInv}</b></span><span>Passive Insight <b>${d.passiveIns}</b></span></div></div>`;
}

function combatBlock(c, d) {
  const cur = c.hp.current == null ? d.hpMax : c.hp.current;
  const dice = Object.entries(d.hitDice).map(([f, n]) => `<span>d${f} used <input type="number" min="0" max="${n}" ${bind(`hitDiceUsed.${f}`, "int", `data-min="0" data-max="${n}"`)} aria-label="d${f} hit dice used"> of ${n}</span>`).join("");
  const pips = (kind, n, cls) => Array.from({ length: 3 }, (_, i) => `<button class="pip ${cls} ${i < n ? "on" : ""}" data-action="death" data-kind="${kind}" data-i="${i}" aria-label="Death save ${kind === "s" ? "success" : "failure"} ${i + 1}"></button>`).join("");
  const speed = c.speedOverride != null ? c.speedOverride : d.speed;
  return `<div class="combat">
    <div class="stat"><span class="l">Armor class</span><span class="n">${d.ac.ac}</span><span class="sub">${esc(d.ac.how)}</span>
      <span class="mini">bonus <input type="number" ${bind("acBonus", "int")} aria-label="Armor class bonus"></span></div>
    <div class="stat"><span class="l">Initiative</span><span class="n">${sgn(d.init)}</span>
      <span class="mini">bonus <input type="number" ${bind("initBonus", "int")} aria-label="Initiative bonus"></span></div>
    <div class="stat"><span class="l">Speed</span><span class="n">${speed}<small style="font-size:0.9rem;font-weight:400"> ft.</small></span><span class="sub">${esc(d.otherSpeeds.join(", "))}</span>
      <span class="mini">set <input type="number" min="0" placeholder="${d.speed}" ${bind("speedOverride", "nullint")} aria-label="Speed override"></span></div>
    <div class="stat hp"><span class="l">Hit points</span>
      <div class="hp-row">
        <input class="hp-cur" type="number" ${bind("hp.current", "nullint")} placeholder="${d.hpMax}" aria-label="Current hit points">
        <span class="hp-max">/ ${d.hpMax}</span>
        <span class="mini" style="margin-left:10px">temp <input type="number" min="0" ${bind("hp.temp", "int", 'data-min="0"')} aria-label="Temporary hit points" style="width:3.4em"></span>
      </div>
      <div class="hp-tools">
        <span><input type="number" min="0" data-focus-key="hpDelta" id="hpDelta" aria-label="Amount of damage or healing" placeholder="0">
          <button class="small-btn" data-action="damage">Damage</button> <button class="small-btn" data-action="heal">Heal</button></span>
        ${dice}
        <span>Death saves: successes <span class="pips">${pips("s", c.deathSaves.s, "")}</span> failures <span class="pips">${pips("f", c.deathSaves.f, "fail")}</span></span>
        <span>max adjust <input type="number" ${bind("hp.bonus", "int")} aria-label="Hit point maximum adjustment"></span>
        <span><button class="small-btn" data-action="short-rest">Short rest</button> <button class="small-btn" data-action="long-rest">Long rest</button></span>
      </div>
    </div>
  </div>`;
}

// 2014 rules apply only when every class on the sheet is a 2014 class.
const isClassic = (c) => c.classes.length > 0 && c.classes.every((k) => (k.edition || "classic") !== "one");

const selectOpts = (pairs, cur) => pairs.map(([v, label]) => `<option value="${esc(v)}" ${String(cur ?? "") === String(v) ? "selected" : ""}>${esc(label)}</option>`).join("");

function statusBlock(c, d) {
  const classic = isClassic(c);
  const concSpells = [...new Set(c.spells.filter(Rules.isConc).map((s) => s.name))].sort();
  const active = new Set(c.conditions);
  const chips = Rules.CONDITIONS.map(([name, text]) => `<button class="cond-chip" data-action="condition" data-name="${esc(name)}" aria-pressed="${active.has(name)}" title="${esc(text)}">${esc(name)}</button>`).join("");
  const exh = Number(c.exhaustion) || 0;
  const ruleLink = (name) => `https://5e.tools/conditionsdiseases.html#${encodeURIComponent(name.toLowerCase())}_${classic ? "phb" : "xphb"}`;
  const notes = Rules.CONDITIONS.filter(([name]) => active.has(name)).map(([name, text]) => [name, text]);
  if (exh) notes.push([`Exhaustion ${exh}`, Rules.exhaustionText(exh, classic), "Exhaustion"]);
  return `<div class="block status">
    <div class="conc ${c.concentration ? "on" : ""}">
      <label class="conc-label" for="concInput">Concentrating on</label>
      <input id="concInput" class="conc-input" list="concSpells" ${bind("concentration")} placeholder="Nothing" autocomplete="off">
      <datalist id="concSpells">${concSpells.map((n) => `<option value="${esc(n)}">`).join("")}</datalist>
      ${c.concentration
        ? `<span class="conc-save">When you take damage: Constitution save <b>${sgn(d.saves.con.value)}</b>, DC 10 or half the damage</span>
           <button class="small-btn" data-action="end-conc">End</button>`
        : `<span class="note">Pick a concentration spell, or type anything.</span>`}
    </div>
    <div class="cond-row">
      <span class="cond-title">Conditions</span>
      <div class="cond-chips">${chips}
        <label class="exh ${exh ? "on" : ""}">Exhaustion <select data-bind="exhaustion" data-type="int" aria-label="Exhaustion level">${selectOpts([0, 1, 2, 3, 4, 5, 6].map((n) => [n, n ? String(n) : "none"]), exh)}</select></label>
      </div>
    </div>
    ${notes.length ? `<ul class="cond-notes">${notes.map(([name, text, link]) => `<li><b>${esc(name)}</b> ${esc(text)} <a href="${esc(ruleLink(link || name))}" target="_blank" rel="noopener" class="link-btn">Full rules</a></li>`).join("")}</ul>` : ""}
  </div>`;
}

// A limited-use counter. Pips when small (filled = used, like spell slots), a number box when large.
function counter(kind, uid, used, max, label) {
  max = Math.max(0, Number(max) || 0);
  used = Math.min(max, Math.max(0, Number(used) || 0));
  const left = max - used;
  const data = `data-kind="${kind}" data-uid="${esc(uid)}"`;
  const body = max <= 12
    ? `<span class="pips">${Array.from({ length: max }, (_, i) => `<button class="pip ${i < used ? "on" : ""}" data-action="ctr-pip" ${data} data-i="${i}" aria-label="${esc(label)} ${i + 1}${i < used ? " (used)" : ""}"></button>`).join("")}</span>
       <span class="ctr-left">${left} of ${max} left</span>`
    : `<input type="number" class="ctr-input" min="0" max="${max}" value="${left}" data-counter="${kind}" data-uid="${esc(uid)}" data-focus-key="ctr:${kind}:${esc(uid)}" aria-label="${esc(label)} left"><span class="ctr-left">of ${max} left</span>`;
  return `<span class="counter">
    <button class="step" data-action="ctr-use" ${data} ${left <= 0 ? "disabled" : ""} aria-label="Use one ${esc(label)}" title="Use one">−</button>
    ${body}
    <button class="step" data-action="ctr-regain" ${data} ${used <= 0 ? "disabled" : ""} aria-label="Regain one ${esc(label)}" title="Regain one">+</button>
  </span>`;
}

function counterRef(kind, uid) {
  const c = state.char;
  if (kind === "tracker") { const t = c.trackers.find((x) => x.uid === uid); return t && { o: t, used: "used", max: Number(t.max) || 0 }; }
  const i = c.inventory.find((x) => x.uid === uid);
  return i && { o: i, used: "chargesUsed", max: Number(i.charges) || 0 };
}

function setUsed(kind, uid, fn) {
  const r = counterRef(kind, uid);
  if (!r) return;
  const cur = Math.min(r.max, Number(r.o[r.used]) || 0);
  r.o[r.used] = Math.min(r.max, Math.max(0, fn(cur)));
  save(); render();
}

function rechargeNote(i) {
  if (!i.recharge) return "";
  const amt = i.rechargeAmount && !/^\s*$/.test(i.rechargeAmount) ? `regains ${i.rechargeAmount}` : "regains all";
  return i.recharge === "special" ? "regains charges as described" : `${amt} ${Rules.RECHARGE[i.recharge] || i.recharge}`;
}

function trackersBlock(c) {
  const charged = c.inventory.filter((i) => Number(i.charges) > 0);
  const rows = c.trackers.map((t) => `<div class="tracker">
      <input class="tracker-name" ${bind(`trackers.#${t.uid}.name`)} data-live="1" placeholder="Name, e.g. Rage" aria-label="Tracker name">
      ${counter("tracker", t.uid, t.used, t.max, t.name || "use")}
      <span class="tracker-set">
        <label>max <input type="number" min="0" max="99" ${bind(`trackers.#${t.uid}.max`, "int", 'data-min="0" data-max="99"')} aria-label="${esc(t.name || "Tracker")} maximum"></label>
        <label>resets on <select data-bind="trackers.#${t.uid}.reset" aria-label="${esc(t.name || "Tracker")} resets on">${selectOpts(Rules.TRACKER_RESETS, t.reset)}</select></label>
        <button class="icon-btn" data-action="remove-tracker" data-uid="${t.uid}" title="Remove tracker" aria-label="Remove ${esc(t.name || "tracker")}">×</button>
      </span>
    </div>`).join("");
  const items = charged.map((i) => `<div class="tracker">
      <span class="tracker-name item-name" title="Charges on an item in your inventory">${esc(i.name)}</span>
      ${counter("item", i.uid, i.chargesUsed, i.charges, `${i.name} charge`)}
      <span class="tracker-set note">${esc(rechargeNote(i) || "charges")}</span>
    </div>`).join("");
  return `<div class="block trackers-block">
    <h2 class="section-title">Trackers <span class="aside"><button class="small-btn" data-action="add-tracker">Add tracker</button></span></h2>
    ${rows || items ? `<div class="trackers">${rows}${items}</div>`
      : `<p class="empty">Track anything with limited uses, such as Rage, Focus Points, Channel Divinity or Lucky. Set its maximum and when it comes back, and the rest buttons refill it. Magic items with charges show up here too.</p>`}
  </div>`;
}

function choicesBlock(d) {
  if (!d.hints.length) return "";
  return `<div class="choices"><h3>Choices to make</h3><ul>${d.hints.map((h) => `<li><b>${esc(h.from)}</b><span>${esc(h.text)}</span>
    <button class="icon-btn" data-action="dismiss-hint" data-id="${esc(h.id)}" title="Mark as done" aria-label="Mark as done">×</button></li>`).join("")}</ul></div>`;
}

function attacksBlock(c, d) {
  const U = (a) => a.toUpperCase();
  const statSel = (path, value, blank, title) => `<select class="cell stat" data-bind="${esc(path)}" aria-label="Stat used to hit" title="${esc(title)}">${selectOpts([...(blank ? [["", "—"]] : []), ...Rules.ABILS.map((a) => [a, U(a)])], value)}</select>`;
  const profBox = (path, on, title, disabled) => `<input type="checkbox" class="prep" data-bind="${esc(path)}" data-type="bool" ${on ? "checked" : ""} ${disabled ? "disabled" : ""} aria-label="Proficient" title="${esc(title)}">`;
  const auto = d.attacks.map((a) => `<tr><td>${esc(a.name)}</td>
    <td>${statSel(`inventory.#${a.uid}.atkAbil`, a.abil, false, `Stat used to hit. Default for this weapon: ${U(a.autoAbil)}`)}</td>
    <td class="ctr">${profBox(`inventory.#${a.uid}.atkProf`, a.prof, `Proficient. Auto-detected: ${a.autoProf ? "yes" : "no"}`)}</td>
    <td class="num">${esc(a.hit)}</td><td class="num">${esc(a.dmg)} <span class="muted" style="font-weight:400">${esc(a.type)}</span></td><td class="note">${esc(a.notes)}</td><td></td></tr>`).join("");
  const custom = c.attacks.map((a) => {
    const x = d.customAttacks.find((y) => y.uid === a.uid) || { abil: "", prof: true, hit: null };
    const hitCell = x.abil
      ? `<b>${esc(x.hit)}</b> <input class="cell" style="width:2.6em" ${bind(`attacks.#${a.uid}.hit`, "", 'aria-label="Extra attack bonus" placeholder="+0" title="Extra bonus, e.g. +1 for a magic weapon"')}>`
      : `<input class="cell" style="width:3.5em" ${bind(`attacks.#${a.uid}.hit`, "", 'aria-label="Attack bonus" placeholder="+0"')}>`;
    return `<tr>
    <td><input class="cell" ${bind(`attacks.#${a.uid}.name`, "", 'aria-label="Attack name" placeholder="Name"')} data-live="1"></td>
    <td>${statSel(`attacks.#${a.uid}.abil`, x.abil, true, "Stat used to hit. Pick — to type the whole bonus yourself")}</td>
    <td class="ctr">${profBox(`attacks.#${a.uid}.prof`, x.prof, "Proficient", !x.abil)}</td>
    <td class="num">${hitCell}</td>
    <td class="num"><input class="cell" ${bind(`attacks.#${a.uid}.dmg`, "", 'aria-label="Damage" placeholder="1d6 + 2 fire"')} data-live="1"></td>
    <td><input class="cell" ${bind(`attacks.#${a.uid}.notes`, "", 'aria-label="Notes" placeholder="Notes"')} data-live="1"></td>
    <td><button class="icon-btn" data-action="remove-attack" data-uid="${a.uid}" aria-label="Remove attack">×</button></td></tr>`;
  }).join("");
  return `<div class="block" style="margin-top:22px"><h2 class="section-title">Attacks <span class="aside"><button class="small-btn" data-action="add-attack">Add attack</button></span></h2>
    ${auto || custom ? `<div class="table-wrap"><table class="table attacks"><thead><tr><th style="width:22%">Name</th><th style="width:4.5em">Stat</th><th style="width:3em" class="ctr">Prof</th><th style="width:5.5em">Hit</th><th style="width:24%">Damage</th><th>Notes</th><th style="width:24px"></th></tr></thead><tbody>${auto}${custom}</tbody></table></div>`
      : `<p class="empty">Equip a weapon in your inventory to see its attack here, or add a custom attack.</p>`}
  </div>`;
}

// ------------------------------------------------------------------ tabs

const TABS = [
  ["features", "Features"], ["spells", "Spells"], ["inventory", "Inventory"],
  ["proficiencies", "Proficiencies"], ["companions", "Companions"], ["notes", "Notes"],
];

function tabsBlock(c, d) {
  const counts = { spells: c.spells.length, inventory: c.inventory.length, companions: c.companions.length };
  const tabs = TABS.map(([id, label]) => `<button class="tab" role="tab" id="tab-${id}" aria-controls="panel-${id}" aria-selected="${state.tab === id}" data-action="tab" data-tab="${id}">${label}${counts[id] ? `<span class="count">${counts[id]}</span>` : ""}</button>`).join("");
  const panels = TABS.map(([id, label]) => {
    const show = state.printing || state.tab === id;
    if (!show) return "";
    const body = { features: featuresPanel, spells: spellsPanel, inventory: inventoryPanel, proficiencies: profsPanel, companions: companionsPanel, notes: notesPanel }[id](c, d);
    return `<div class="tabpanel" role="tabpanel" id="panel-${id}" aria-labelledby="tab-${id}" data-title="${label}">${body}</div>`;
  }).join("");
  return `<div class="tabs" role="tablist">${tabs}</div>${panels}`;
}

function featItem({ key, name, lvl, meta, entries, future, actions, html }) {
  const open = state.printing || state.open.has(key);
  return `<div class="feat ${open ? "open" : ""} ${future ? "future" : ""}">
    <button class="feat-head" data-action="toggle" data-key="${esc(key)}" aria-expanded="${open}">
      ${lvl !== undefined ? `<span class="feat-lvl">${lvl ? `Level ${lvl}` : ""}</span>` : ""}
      <span class="feat-name">${esc(name)}</span>${meta ? `<span class="feat-meta">${esc(meta)}</span>` : ""}<span class="feat-caret" aria-hidden="true">▸</span>
    </button>
    ${open ? `<div class="feat-body rt" ${lvl === undefined ? 'style="padding-left:0"' : ""}>${html || ""}${R.entries(entries)}${actions ? `<div class="feat-actions">${actions}</div>` : ""}</div>` : ""}
  </div>`;
}

function entryItems(entries, prefix) {
  const intro = [], items = [];
  (entries || []).forEach((e, i) => {
    if (e && typeof e === "object" && e.name && (e.type === "entries" || e.type === undefined || e.type === "section")) items.push({ key: `${prefix}:${i}`, name: R.plain(e.name), entries: e.entries });
    else intro.push(e);
  });
  if (intro.length) items.unshift({ key: `${prefix}:intro`, name: "Details", entries: intro });
  return items;
}

function sourceLine(o) { return `<span class="src">${esc(o.source || "")}</span>`; }
function openLink(url) { return url ? `<a class="small-btn" href="${esc(url)}" target="_blank" rel="noopener" style="text-decoration:none">Open on 5e.tools</a>` : ""; }

function featuresPanel(c, d) {
  let html = "";
  const nothing = !c.classes.length && !c.species && !c.background && !c.feats.length && !c.features.length;
  if (nothing) {
    return `<div class="getting-started"><b>Start by pasting links into the bar at the top.</b> Try these:
      <ul style="margin:8px 0 0;padding-left:1.2em">
        <li>A class: <code>https://5e.tools/classes.html#wizard_xphb</code></li>
        <li>A class with a subclass picked on 5e.tools: <code>https://5e.tools/classes.html#fighter_xphb,state:sub_champion_xphb=b1</code></li>
        <li>A species: <code>https://5e.tools/races.html#elf_xphb</code></li>
        <li>A background: <code>https://5e.tools/backgrounds.html#sage_xphb</code></li>
        <li>Spells, feats, items and creatures work the same way.</li>
      </ul></div>`;
  }
  c.classes.forEach((k) => {
    const feats = [];
    const scChosen = !!k.subclass;
    (k.features || []).forEach((f, i) => {
      if (scChosen && f.gainSubclassFeature && /subclass feature$/i.test(f.name)) return;
      feats.push(Object.assign({ order: 0, i }, f));
    });
    if (k.subclass) k.subclass.features.forEach((f, i) => feats.push(Object.assign({ order: 1, i, sub: true }, f)));
    feats.sort((a, b) => a.level - b.level || a.order - b.order || a.i - b.i);
    const shown = feats.filter((f) => state.showFuture || f.level <= k.level);
    const options = (k.subclasses || []).slice().sort((a, b) => a.name.localeCompare(b.name))
      .map((s) => `<option value="${esc(`${s.shortName}|${s.source}`)}" ${k.subclass && k.subclass.shortName === s.shortName && k.subclass.source === s.source ? "selected" : ""}>${esc(s.name)} (${esc(s.source)})</option>`).join("");
    html += `<div class="group">
      <div class="group-head"><h3>${esc(k.name)} ${k.level}${k.subclass ? ` · ${esc(k.subclass.name)}` : ""}</h3>${sourceLine(k)}
        <div class="tools">
          <select data-subclass-for="${k.uid}" aria-label="${esc(k.subclassTitle || "Subclass")}"><option value="">${esc(k.subclassTitle || "Subclass")}: none</option>${options}</select>
        </div>
      </div>
      ${shown.map((f) => featItem({ key: `${k.uid}:${f.sub ? "s" : "c"}:${f.name}:${f.level}`, name: f.name, lvl: f.level, meta: f.sub ? k.subclass.shortName || k.subclass.name : "", entries: f.entries, future: f.level > k.level })).join("")}
    </div>`;
  });
  if (c.classes.length) {
    html += `<p class="note" style="margin-top:-14px;margin-bottom:22px"><label><input type="checkbox" data-ui="showFuture" ${state.showFuture ? "checked" : ""}> Show features from higher levels</label></p>`;
  }
  if (c.species) {
    const s = c.species;
    const sp = typeof s.speed === "number" ? `${s.speed} ft.` : s.speed && s.speed.walk ? `${s.speed.walk} ft.` : "";
    const meta = [(s.size || []).map(Rules.sizeName).join(" or "), (s.creatureTypes || []).map(Rules.titleCase).join(", "), sp && `speed ${sp}`, s.darkvision && `darkvision ${s.darkvision} ft.`].filter(Boolean).join(", ");
    html += `<div class="group"><div class="group-head"><h3>${esc(s.name)}</h3>${sourceLine(s)}<span class="feat-meta">${esc(meta)}</span>
      <div class="tools">${openLink(s.url)}</div></div>
      ${entryItems(s.entries, `sp:${s.uid}`).map((it) => featItem(it)).join("")}</div>`;
  }
  if (c.background) {
    const b = c.background;
    html += `<div class="group"><div class="group-head"><h3>${esc(b.name)}</h3>${sourceLine(b)}<span class="feat-meta">Background</span>
      <div class="tools">${openLink(b.url)}</div></div>
      ${entryItems(b.entries, `bg:${b.uid}`).map((it) => featItem(it)).join("")}</div>`;
  }
  if (c.feats.length) {
    html += `<div class="group"><div class="group-head"><h3>Feats</h3></div>
      ${c.feats.map((f) => featItem({ key: `ft:${f.uid}`, name: f.displayName || f.name, meta: [f.source, f.from && `from ${f.from}`].filter(Boolean).join(", "), entries: f.entries,
        actions: `${openLink(f.url)}<button class="small-btn danger" data-action="remove-feat" data-uid="${f.uid}">Remove feat</button>` })).join("")}</div>`;
  }
  if (c.features.length) {
    html += `<div class="group"><div class="group-head"><h3>Other features</h3></div>
      ${c.features.map((f) => featItem({ key: `of:${f.uid}`, name: f.name, meta: f.source, entries: f.entries,
        actions: `${openLink(f.url)}<button class="small-btn danger" data-action="remove-feature" data-uid="${f.uid}">Remove</button>` })).join("")}</div>`;
  }
  return html;
}

function spellsPanel(c, d) {
  const sc = d.sc;
  let html = "";
  html += `<div class="spell-toolbar"><button class="btn btn-primary" data-action="spellbook">Browse and add spells</button>
    <span class="note">Pick spells from your class's full list, or paste spell links into the bar at the top.</span></div>`;
  if (sc.casters.length) {
    html += `<div class="casters">${sc.casters.map((k, i) => {
      const levels = [];
      if (k.cantrips) levels.push([0, "Cantrips"]);
      for (let l = 1; l <= k.maxLevel; l++) levels.push([l, `Level ${l}`]);
      return `<div class="caster"><h4>${esc(k.name)}${k.abil ? ` <span class="muted" style="font-weight:400">${Rules.ABIL_NAMES[k.abil]}</span>` : ""}</h4>
      <div class="nums"><div><b>${k.dc ?? "—"}</b><span>Spell save DC</span></div><div><b>${k.atk ?? "—"}</b><span>Spell attack</span></div></div>
      <div class="counts">${[k.cantrips != null && `${k.cantrips} cantrips`, k.prepared != null && `${k.prepared} prepared spells`, k.known != null && `${k.known} spells known`].filter(Boolean).join(", ")}</div>
      ${levels.length ? `<div class="list-links"><span class="note">${esc(k.listClass)} spells on 5e.tools:</span>
        ${levels.map(([l, label]) => `<a class="list-link" href="${esc(Data.spellListUrl(k.listClass, l))}" target="_blank" rel="noopener" title="Open the ${esc(label.toLowerCase())} ${esc(k.listClass)} spell list on 5e.tools">${label}</a>`).join("")}</div>` : ""}
      <button class="small-btn" data-action="spellbook" data-caster="${i}" style="margin-top:8px">Browse the ${esc(k.listClass)} list</button>
      </div>`;
    }).join("")}</div>`;
  }
  const slotPips = (lvl, n) => {
    const used = Number(c.slotsUsed[lvl] || 0);
    return `<span class="pips">${Array.from({ length: n }, (_, i) => `<button class="pip slot ${i < used ? "on" : ""}" data-action="slot" data-level="${lvl}" data-i="${i}" aria-label="Level ${lvl} slot ${i + 1}${i < used ? " (used)" : ""}"></button>`).join("")}</span>`;
  };
  if (sc.slots.length || sc.pact) {
    html += `<div class="slots">${sc.slots.map((n, i) => `<span class="slot-lvl">Level ${i + 1} ${slotPips(i + 1, n)}</span>`).join("")}
      ${sc.pact ? `<span class="slot-lvl">Pact magic, level ${sc.pact[1]} <span class="pips">${Array.from({ length: sc.pact[0] }, (_, i) => `<button class="pip slot ${i < c.pactUsed ? "on" : ""}" data-action="pact" data-i="${i}" aria-label="Pact slot ${i + 1}"></button>`).join("")}</span></span>` : ""}
      <span class="note">filled = used</span></div>`;
  }
  if (!c.spells.length) {
    return html + `<p class="empty">No spells yet. Use <b>Browse and add spells</b> to pick from your class's list, or paste a spell link from 5e.tools, such as <code>https://5e.tools/spells.html#fire%20bolt_xphb</code>. You can also Alt-click any spell named in a feature's text.</p>`;
  }
  const byLevel = {};
  c.spells.forEach((s) => { (byLevel[s.level || 0] = byLevel[s.level || 0] || []).push(s); });
  Object.keys(byLevel).sort((a, b) => a - b).forEach((lvl) => {
    const list = byLevel[lvl].sort((a, b) => a.name.localeCompare(b.name));
    const prepCount = list.filter((s) => s.prepared).length;
    const main = sc.casters[0];
    html += `<h3 class="spell-level-head">${lvl === "0" ? "Cantrips" : `Level ${lvl}`}${lvl !== "0" ? `<span class="note" style="font-weight:400">${prepCount} prepared</span>` : ""}
      <span class="level-tools"><button class="link-btn" data-action="spellbook" data-level="${lvl}">Add more</button>${main ? `<a class="link-btn" href="${esc(Data.spellListUrl(main.listClass, Number(lvl)))}" target="_blank" rel="noopener">${esc(main.listClass)} list on 5e.tools</a>` : ""}</span></h3>`;
    html += list.map((s) => {
      const key = `spell:${s.uid}`;
      const open = state.printing || state.open.has(key);
      const concOn = Rules.isConc(s) && c.concentration === s.name;
      const tags = `${Rules.isConc(s) ? `<span class="tag ${concOn ? "on" : ""}" title="${concOn ? "You're concentrating on this" : "Concentration"}">C</span>` : ""}${Rules.isRitual(s) ? '<span class="tag" title="Ritual">R</span>' : ""}`;
      return `<div class="feat ${open ? "open" : ""}"><div style="display:flex;align-items:center;gap:10px">
        ${s.level ? `<input type="checkbox" class="prep" ${bind(`spells.#${s.uid}.prepared`, "bool")} aria-label="Prepared: ${esc(s.name)}" title="Prepared">` : `<span style="width:15px"></span>`}
        <button class="feat-head" data-action="toggle" data-key="${key}" aria-expanded="${open}">
          <span class="feat-name">${esc(s.name)}${tags}</span>
          <span class="feat-meta">${esc(Rules.spellTime(s, true))}, ${esc(Rules.spellRange(s))}</span>
          <span class="feat-meta muted">${esc(s.source)}</span><span class="feat-caret" aria-hidden="true">▸</span>
        </button></div>
        ${open ? `<div class="feat-body rt" style="padding-left:25px">
          <p class="feat-meta" style="font-style:italic">${esc(Rules.spellLevelSchool(s))}${Rules.isRitual(s) ? " (ritual)" : ""}</p>
          <div class="spell-facts"><div><b>Casting time</b>${esc(Rules.spellTime(s))}</div><div><b>Range</b>${esc(Rules.spellRange(s))}</div>
          <div><b>Components</b>${esc(Rules.spellComponents(s))}</div><div><b>Duration</b>${esc(Rules.spellDuration(s))}</div></div>
          ${R.entries(s.entries)}${R.entries(s.entriesHigherLevel)}
          <div class="feat-actions">${Rules.isConc(s) ? (concOn ? `<button class="small-btn" data-action="end-conc">Stop concentrating</button>` : `<button class="small-btn" data-action="concentrate" data-name="${esc(s.name)}">Concentrate on this</button>`) : ""}${openLink(s.url)}<button class="small-btn danger" data-action="remove-spell" data-uid="${s.uid}">Remove spell</button></div>
        </div>` : ""}</div>`;
    }).join("");
  });
  return html;
}

function inventoryPanel(c, d) {
  const coins = ["cp", "sp", "ep", "gp", "pp"].map((k) => `<label class="coin"><input type="number" min="0" ${bind(`currency.${k}`, "int", 'data-min="0"')} aria-label="${k.toUpperCase()}"><span>${k.toUpperCase()}</span></label>`).join("");
  const total = d.weight + d.coinWeight;
  let html = `<div class="inv-head"><div class="coins">${coins}</div>
    <div class="carry">Carrying <b>${fmtLb(total)}</b> of ${d.capacity} lb${d.coinWeight >= 0.01 ? ` (coins ${fmtLb(d.coinWeight)})` : ""}<br>Attuned to <b>${d.attuned}</b> of 3 items</div></div>`;
  if (c.inventory.length) {
    html += `<div class="table-wrap"><table class="table"><thead><tr><th style="width:52px">Equip</th><th>Item</th><th style="width:64px">Qty</th><th style="width:70px">Weight</th><th style="width:70px"></th><th style="width:24px"></th></tr></thead><tbody>`;
    c.inventory.forEach((i) => {
      const key = `inv:${i.uid}`;
      const open = state.printing || state.open.has(key);
      html += `<tr class="inv-row">
        <td><input type="checkbox" class="prep" ${bind(`inventory.#${i.uid}.equipped`, "bool")} aria-label="Equip ${esc(i.name)}"></td>
        <td><button class="inv-name" data-action="toggle" data-key="${key}" aria-expanded="${open}">${esc(i.name)}</button><div class="note">${esc(Rules.itemMeta(i))}</div>
          ${Number(i.charges) > 0 ? `<div class="inv-charges"><span class="note">Charges</span> ${counter("item", i.uid, i.chargesUsed, i.charges, `${i.name} charge`)}<span class="note">${esc(rechargeNote(i))}</span></div>` : ""}</td>
        <td><input class="qty" type="number" min="0" ${bind(`inventory.#${i.uid}.qty`, "int", 'data-min="0"')} aria-label="Quantity of ${esc(i.name)}"></td>
        <td class="muted">${i.weight ? fmtLb(i.weight * i.qty) : "—"}</td>
        <td>${i.reqAttune ? `<button class="attune" data-action="attune" data-uid="${i.uid}" aria-pressed="${!!i.attuned}" title="${esc(i.reqAttune)}">${i.attuned ? "Attuned" : "Attune"}</button>` : ""}</td>
        <td><button class="icon-btn" data-action="remove-item" data-uid="${i.uid}" aria-label="Remove ${esc(i.name)}">×</button></td></tr>`;
      if (open) {
        html += `<tr class="inv-detail"><td></td><td colspan="5"><div class="rt">${R.entries(i.entries) || (i.source ? "" : `<p class="muted">Custom item.</p>`)}</div>
          <div class="stack" style="max-width:78ch"><label>Notes<textarea class="area" style="min-height:50px" ${bind(`inventory.#${i.uid}.notes`)} data-live="1">${esc(i.notes || "")}</textarea></label></div>
          <div class="feat-actions charge-set">
            <label class="note">Charges <input type="number" min="0" max="999" style="width:4em" ${bind(`inventory.#${i.uid}.charges`, "int", 'data-min="0" data-max="999"')}></label>
            <label class="note">Regains <select data-bind="inventory.#${i.uid}.recharge">${selectOpts([["", "by hand"], ...Object.entries(Rules.RECHARGE)], i.recharge)}</select></label>
            ${i.recharge && i.recharge !== "special" ? `<label class="note">How many <input style="width:6em" ${bind(`inventory.#${i.uid}.rechargeAmount`)} placeholder="all" title="A number or dice, such as 1d6 + 1. Leave empty to regain all."></label>` : ""}
          </div>
          <div class="feat-actions">${i.source ? "" : `<label class="note">Weight (lb) <input type="number" min="0" step="0.1" style="width:5em" ${bind(`inventory.#${i.uid}.weight`, "num")}></label>`}${openLink(i.url)}</div></td></tr>`;
      }
    });
    html += `</tbody></table></div>`;
  } else {
    html += `<p class="empty">No items yet. Paste an item link such as <code>https://5e.tools/items.html#longsword_xphb</code>, or add your own below. Tick Equip on armor and weapons to update your AC and attacks.</p>`;
  }
  html += `<div class="add-row"><input id="customItem" data-focus-key="customItem" placeholder="Item name" aria-label="Custom item name"><button class="small-btn" data-action="add-item">Add custom item</button></div>`;
  return html;
}

function profsPanel(c, d) {
  const p = d.profs;
  const s = c.species || {};
  const list = (a) => (a.length ? esc(a.join(", ")) : `<span class="muted">None yet</span>`);
  const resist = (s.resist || []).map((r) => (typeof r === "string" ? r : (r.resist || []).join(", "))).filter(Boolean);
  let html = `<dl class="prof-list">
    <dt>Armor</dt><dd>${list(p.armor)}</dd>
    <dt>Weapons</dt><dd>${list(p.weapons)}</dd>
    <dt>Tools</dt><dd>${list(p.tools)}</dd>
    <dt>Languages</dt><dd>${list(p.languages)}</dd>
    ${s.darkvision ? `<dt>Senses</dt><dd>Darkvision ${s.darkvision} ft.</dd>` : ""}
    ${resist.length ? `<dt>Resistances</dt><dd>${esc(resist.map(Rules.titleCase).join(", "))}</dd>` : ""}
  </dl>
  <div class="stack">
    <label>Other proficiencies, languages and choices you've made<textarea class="area" ${bind("extraProficiencies")} data-live="1" placeholder="e.g. Elvish, Thieves' Tools, Herbalism Kit">${esc(c.extraProficiencies || "")}</textarea></label>
  </div>`;
  if (c.dismissedHints.length) html += `<p class="note" style="margin-top:14px">${c.dismissedHints.length} reminder${c.dismissedHints.length > 1 ? "s" : ""} marked done. <button class="small-btn" data-action="restore-hints">Show them again</button></p>`;
  if (c.imports.length) {
    html += `<h3 class="section-title" style="margin-top:24px">Recently added from 5e.tools</h3><ul class="note" style="padding-left:1.2em;margin:0">${c.imports.slice(0, 15).map((i) => `<li><a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.name)}</a> (${esc(i.kind)})</li>`).join("")}</ul>`;
  }
  return html;
}

const ALIGN = { L: "lawful", N: "neutral", C: "chaotic", G: "good", E: "evil", U: "unaligned", A: "any alignment" };

function monsterBlock(m) {
  const size = (m.size || []).map(Rules.sizeName).join(" or ");
  const type = typeof m.type === "string" ? m.type : m.type ? `${m.type.type}${m.type.tags ? ` (${m.type.tags.map((t) => (typeof t === "string" ? t : t.tag)).join(", ")})` : ""}` : "";
  const align = (m.alignment || []).map((a) => (typeof a === "string" ? ALIGN[a] || a : "")).join(" ");
  const ac = (m.ac || []).map((a) => (typeof a === "number" ? a : `${a.ac}${a.from ? ` (${a.from.map(R.plain).join(", ")})` : ""}${a.condition ? ` ${R.plain(a.condition)}` : ""}`)).join(", ");
  const hp = m.hp ? (m.hp.average != null ? `${m.hp.average} (${m.hp.formula})` : m.hp.special || "") : "";
  const speed = m.speed ? Object.entries(m.speed).filter(([k]) => k !== "canHover").map(([k, v]) => `${k === "walk" ? "" : `${k} `}${typeof v === "object" ? `${v.number} ft. ${v.condition || ""}` : `${v} ft.`}`).join(", ") : "";
  const kv = (o) => Object.entries(o || {}).map(([k, v]) => `${Rules.titleCase(k)} ${v}`).join(", ");
  const flat = (arr, key) => (arr || []).map((x) => (typeof x === "string" ? x : x[key] ? `${flat(x[key], key)}${x.note ? ` ${x.note}` : ""}` : x.special || "")).join(", ");
  const line = (label, v) => (v ? `<p class="sb-line"><b>${label}</b> ${R.inline(String(v))}</p>` : "");
  const named = (arr) => (arr || []).map((t) => R.entry({ type: "entries", name: t.name, entries: t.entries }, 1)).join("");
  const sect = (title, arr) => (arr && arr.length ? `<h4 class="sb-section">${title}</h4>${named(arr)}` : "");
  const cr = typeof m.cr === "object" ? m.cr.cr : m.cr;
  return `<div class="statblock rt">
    <p class="sb-meta">${esc([size, type, align].filter(Boolean).join(" "))}</p>
    ${line("Armor Class", ac)}${line("Hit Points", hp)}${line("Speed", speed)}
    <div class="sb-abils">${Rules.ABILS.map((a) => `<div><b>${a.toUpperCase()}</b>${m[a] ?? "—"} (${sgn(Rules.mod(m[a] ?? 10))})</div>`).join("")}</div>
    ${line("Saving Throws", kv(m.save))}${line("Skills", kv(m.skill))}
    ${line("Damage Vulnerabilities", flat(m.vulnerable, "vulnerable"))}${line("Damage Resistances", flat(m.resist, "resist"))}
    ${line("Damage Immunities", flat(m.immune, "immune"))}${line("Condition Immunities", flat(m.conditionImmune, "conditionImmune"))}
    ${line("Senses", [...(m.senses || []), m.passive != null ? `passive Perception ${m.passive}` : ""].filter(Boolean).join(", "))}
    ${line("Languages", (m.languages || []).join(", ") || "—")}${line("Challenge", cr)}
    ${named(m.trait)}${(m.spellcasting || []).map((s) => R.entry(Object.assign({ type: "spellcasting" }, s))).join("")}
    ${sect("Actions", m.action)}${sect("Bonus actions", m.bonus)}${sect("Reactions", m.reaction)}${sect("Legendary actions", m.legendary)}
  </div>`;
}

function companionsPanel(c) {
  if (!c.companions.length) return `<p class="empty">Add familiars, mounts, animal companions or Wild Shape forms by pasting a bestiary link, such as <code>https://5e.tools/bestiary.html#owl_xmm</code>.</p>`;
  return c.companions.map((m) => `<div class="group">
    <div class="group-head"><h3>${esc(m.name)}</h3>${sourceLine(m)}
      <div class="tools"><label class="note">HP <input type="number" style="width:4em" ${bind(`companions.#${m.uid}.hp`, "nullint")} placeholder="${esc(m.entry.hp && m.entry.hp.average != null ? m.entry.hp.average : "")}" aria-label="${esc(m.name)} current hit points"></label>
      ${openLink(m.url)}<button class="small-btn danger" data-action="remove-companion" data-uid="${m.uid}">Remove</button></div></div>
    ${monsterBlock(m.entry)}
    <div class="stack" style="margin-top:10px"><label>Notes<textarea class="area" style="min-height:50px" ${bind(`companions.#${m.uid}.notes`)} data-live="1">${esc(m.notes || "")}</textarea></label></div>
  </div>`).join("");
}

function notesPanel(c) {
  const f = (k, label, tall) => `<label>${label}<textarea class="area${tall ? " tall" : ""}" ${bind(`notes.${k}`)} data-live="1">${esc(c.notes[k] || "")}</textarea></label>`;
  return `<div class="notes-grid">${f("personality", "Personality traits")}${f("ideals", "Ideals")}${f("bonds", "Bonds")}${f("flaws", "Flaws")}${f("appearance", "Appearance")}${f("allies", "Allies and organizations")}</div>
    <div class="stack" style="margin-top:16px">${f("backstory", "Backstory", true)}${f("other", "Other notes", true)}</div>`;
}

// ------------------------------------------------------------------ events

const actions = {
  "new-char": () => newChar().catch((e) => toast(e.message, true)),
  "delete-char": async () => {
    const c = state.char;
    if (!c) return;
    if (!confirm(`Delete ${c.name || "this character"}? This can't be undone.`)) return;
    await Store.remove(c.id);
    state.char = null;
    await refreshList();
    if (state.list.length) await loadChar(state.list[0].id); else render();
    toast("Character deleted.");
  },
  export: () => {
    const c = state.char;
    if (!c) return;
    const blob = new Blob([JSON.stringify(c, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${(c.name || "character").replace(/[^\w -]+/g, "").trim() || "character"}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
  print: () => { if (!state.char) return; state.printing = true; render(); setTimeout(() => window.print(), 50); },
  tab: (el) => { state.tab = el.dataset.tab; render(); },
  spellbook: (el) => Spellbook.open({ casterIdx: el.dataset.caster != null ? Number(el.dataset.caster) : 0, level: el.dataset.level != null ? el.dataset.level : "all" }),
  toggle: (el) => { const k = el.dataset.key; state.open.has(k) ? state.open.delete(k) : state.open.add(k); render(); },
  inspiration: () => { state.char.inspiration = !state.char.inspiration; save(); render(); },
  "cycle-skill": (el) => {
    const c = state.char, s = el.dataset.skill, d = Rules.derive(c).skills[s];
    const next = (d.prof + 1) % 3;
    if (next === d.auto) delete c.skills[s]; else c.skills[s] = next;
    save(); render();
  },
  "cycle-save": (el) => {
    const c = state.char, a = el.dataset.abil, d = Rules.derive(c).saves[a];
    const next = d.prof ? 0 : 1;
    if (!!next === d.auto) delete c.saves[a]; else c.saves[a] = next;
    save(); render();
  },
  "remove-class": (el) => { const c = state.char; const k = c.classes.find((x) => x.uid === el.dataset.uid); if (k && confirm(`Remove ${k.name} from this character?`)) { c.classes = c.classes.filter((x) => x !== k); save(); render(); } },
  "remove-species": () => { state.char.species = null; save(); render(); },
  "remove-background": () => { state.char.background = null; save(); render(); },
  "remove-feat": (el) => removeFrom("feats", el.dataset.uid),
  "remove-feature": (el) => removeFrom("features", el.dataset.uid),
  "remove-spell": (el) => removeFrom("spells", el.dataset.uid),
  "remove-item": (el) => removeFrom("inventory", el.dataset.uid),
  "remove-companion": (el) => removeFrom("companions", el.dataset.uid),
  "remove-attack": (el) => removeFrom("attacks", el.dataset.uid),
  "add-attack": () => { state.char.attacks.push({ uid: Rules.uid(), name: "", abil: "str", prof: true, hit: "", dmg: "", notes: "" }); save(); render(); },
  "add-item": () => {
    const input = $("#customItem");
    const name = input.value.trim();
    if (!name) { input.focus(); return; }
    const it = Rules.normalizeItem({ name, source: "" }, "");
    state.char.inventory.push(it);
    save(); render();
    $("#customItem").focus();
  },
  attune: (el) => {
    const i = state.char.inventory.find((x) => x.uid === el.dataset.uid);
    if (!i) return;
    if (!i.attuned && Rules.derive(state.char).attuned >= 3) toast("You're already attuned to 3 items, the usual limit.", true);
    i.attuned = !i.attuned; save(); render();
  },
  slot: (el) => { const c = state.char, l = el.dataset.level, i = Number(el.dataset.i); const used = Number(c.slotsUsed[l] || 0); c.slotsUsed[l] = used > i ? i : i + 1; save(); render(); },
  pact: (el) => { const c = state.char, i = Number(el.dataset.i); c.pactUsed = c.pactUsed > i ? i : i + 1; save(); render(); },
  death: (el) => { const ds = state.char.deathSaves, k = el.dataset.kind, i = Number(el.dataset.i); ds[k] = ds[k] > i ? i : i + 1; save(); render(); },
  damage: () => hpChange(-1),
  heal: () => hpChange(1),
  "short-rest": () => {
    const c = state.char;
    c.pactUsed = 0;
    const back = refill(c, ["short"], ["restShort"]);
    save(); render();
    toast(`Short rest: pact slots restored${back.length ? `. Refilled ${back.join(", ")}` : ""}. Spend hit dice by marking them used and healing.`, false, back.length ? 7000 : 4000);
  },
  "long-rest": () => {
    const c = state.char, d = Rules.derive(c);
    c.hp.current = null; c.hp.temp = 0; c.slotsUsed = {}; c.pactUsed = 0; c.deathSaves = { s: 0, f: 0 };
    const regainAll = c.classes.some((k) => k.edition === "one");
    if (regainAll) c.hitDiceUsed = {};
    else Object.entries(d.hitDice).forEach(([f, n]) => { c.hitDiceUsed[f] = Math.max(0, (c.hitDiceUsed[f] || 0) - Math.max(1, Math.floor(n / 2))); });
    const back = refill(c, ["short", "long"], Rules.LONG_REST_RECHARGE);
    const exh = Number(c.exhaustion) || 0;
    if (exh) c.exhaustion = exh - 1;
    save(); render();
    toast(`Long rest: hit points and spell slots restored${regainAll ? ", all hit dice regained" : ", half your hit dice regained"}${exh ? `, exhaustion down to ${exh - 1 || "none"}` : ""}.${back.length ? ` Refilled ${back.join(", ")}.` : ""}`, false, back.length || exh ? 8000 : 4000);
  },
  "add-tracker": () => {
    const t = { uid: Rules.uid(), name: "", max: 1, used: 0, reset: "long" };
    state.char.trackers.push(t);
    save(); render();
    const el = app.querySelector(`[data-bind="trackers.#${t.uid}.name"]`);
    if (el) el.focus();
  },
  "remove-tracker": (el) => {
    const t = state.char.trackers.find((x) => x.uid === el.dataset.uid);
    if (t && (!t.name || confirm(`Remove the ${t.name} tracker?`))) removeFrom("trackers", t.uid);
  },
  "ctr-use": (el) => setUsed(el.dataset.kind, el.dataset.uid, (u) => u + 1),
  "ctr-regain": (el) => setUsed(el.dataset.kind, el.dataset.uid, (u) => u - 1),
  "ctr-pip": (el) => { const i = Number(el.dataset.i); setUsed(el.dataset.kind, el.dataset.uid, (u) => (u > i ? i : i + 1)); },
  condition: (el) => {
    const c = state.char, name = el.dataset.name;
    if (c.conditions.includes(name)) c.conditions = c.conditions.filter((x) => x !== name);
    else {
      c.conditions.push(name);
      if (c.concentration && Rules.BREAKS_CONCENTRATION.includes(name)) {
        toast(`${name} makes you incapacitated, so your concentration on ${c.concentration} ended.`, false, 7000);
        c.concentration = "";
      }
    }
    save(); render();
  },
  concentrate: (el) => {
    const c = state.char, name = el.dataset.name;
    if (c.concentration && c.concentration !== name) toast(`Stopped concentrating on ${c.concentration}.`);
    c.concentration = name;
    save(); render();
  },
  "end-conc": () => { state.char.concentration = ""; save(); render(); },
  theme: () => {
    const order = ["auto", "light", "dark"];
    setTheme(order[(order.indexOf(currentTheme()) + 1) % order.length]);
  },
  "dismiss-hint": (el) => { state.char.dismissedHints.push(el.dataset.id); save(); render(); },
  "restore-hints": () => { state.char.dismissedHints = []; save(); render(); },
};

// Refills trackers whose reset is in `resets` and item charges whose recharge is in `recharges`.
// Returns a short description of each for the toast.
function refill(c, resets, recharges) {
  const out = [];
  c.trackers.forEach((t) => {
    if (resets.includes(t.reset) && Number(t.used) > 0) { t.used = 0; out.push(t.name || "a tracker"); }
  });
  c.inventory.forEach((i) => {
    const used = Math.min(Number(i.charges) || 0, Number(i.chargesUsed) || 0);
    if (!used || !recharges.includes(i.recharge)) return;
    const roll = String(i.rechargeAmount || "").trim() ? Rules.rollDice(i.rechargeAmount) : null;
    const gained = Math.min(used, roll ? roll.total : used);
    i.chargesUsed = used - gained;
    out.push(`${i.name} +${gained} charge${gained === 1 ? "" : "s"}${roll && roll.rolls.length ? ` (rolled ${roll.total} on ${i.rechargeAmount})` : ""}`);
  });
  return out;
}

function currentTheme() { return localStorage.getItem("5e-sheet:theme") || "auto"; }
function setTheme(t) {
  if (t === "auto") localStorage.removeItem("5e-sheet:theme"); else localStorage.setItem("5e-sheet:theme", t);
  document.documentElement.style.colorScheme = t === "auto" ? "" : t;
  const btn = $("#themeBtn");
  if (btn) {
    btn.textContent = { auto: "◐ Auto", light: "☀ Light", dark: "☾ Dark" }[t];
    btn.title = { auto: "Theme follows your device. Click for light.", light: "Light theme. Click for dark.", dark: "Dark theme. Click to follow your device." }[t];
  }
}

function removeFrom(list, uid) {
  const c = state.char;
  c[list] = c[list].filter((x) => x.uid !== uid);
  save(); render();
}

function hpChange(sign) {
  const c = state.char, d = Rules.derive(c);
  const amt = parseInt($("#hpDelta").value, 10);
  if (!amt || amt < 0) { $("#hpDelta").focus(); return; }
  let cur = c.hp.current == null ? d.hpMax : c.hp.current;
  if (sign < 0) {
    let left = amt;
    const fromTemp = Math.min(c.hp.temp || 0, left);
    c.hp.temp = (c.hp.temp || 0) - fromTemp; left -= fromTemp;
    cur = Math.max(0, cur - left);
    if (c.concentration) {
      if (cur === 0) { toast(`You dropped to 0 hit points, so your concentration on ${c.concentration} ended.`, false, 8000); c.concentration = ""; }
      else toast(`Concentration check for ${c.concentration}: Constitution save DC ${Rules.concentrationDC(amt)} (your bonus ${sgn(d.saves.con.value)}).`, false, 10000);
    }
  } else {
    cur = Math.min(d.hpMax, cur + amt);
    if (cur > 0) c.deathSaves = { s: 0, f: 0 };
  }
  c.hp.current = cur >= d.hpMax ? null : cur;
  save(); render();
}

document.addEventListener("click", (e) => {
  const link = e.target.closest("a[data-import]");
  if (link && e.altKey) { e.preventDefault(); importLinks(link.dataset.import); return; }
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const fn = actions[el.dataset.action];
  if (fn) { e.preventDefault(); Promise.resolve(fn(el)).catch((err) => toast(err.message, true)); }
});

app.addEventListener("input", (e) => {
  const el = e.target;
  if (!el.dataset.bind) return;
  setFromInput(el);
  save();
});

app.addEventListener("change", async (e) => {
  const el = e.target;
  if (el.dataset.bind) { setFromInput(el); save(); if (!el.dataset.live) scheduleRender(); return; }
  if (el.dataset.ui === "showFuture") { state.showFuture = el.checked; render(); return; }
  if (el.dataset.counter) {
    const r = counterRef(el.dataset.counter, el.dataset.uid);
    const left = parseInt(el.value, 10);
    if (r && !isNaN(left)) setUsed(el.dataset.counter, el.dataset.uid, () => r.max - left); else render();
    return;
  }
  if (el.dataset.subclassFor) {
    const k = state.char.classes.find((x) => x.uid === el.dataset.subclassFor);
    if (!k) return;
    if (!el.value) { k.subclass = null; save(); render(); return; }
    const [shortName, source] = el.value.split("|");
    try {
      const r = await Data.subclass(k.name, k.source, shortName, source);
      k.subclass = r.entry;
      save(); render();
      toast(`${k.name} subclass set to ${r.entry.name}`);
    } catch (err) { toast(err.message, true); render(); }
  }
});

app.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.id === "customItem") { e.preventDefault(); actions["add-item"](); }
  if (e.key === "Enter" && e.target.id === "hpDelta") { e.preventDefault(); actions[e.shiftKey ? "heal" : "damage"](); }
});

// top bar
$("#charSelect").addEventListener("change", (e) => { if (e.target.value) loadChar(e.target.value).catch((err) => toast(err.message, true)); });
$("#importFile").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!data || typeof data !== "object" || !data.abilities) throw new Error("That file isn't a character exported from this sheet.");
    await newChar(data);
    toast(`Imported ${data.name || "character"}.`);
  } catch (err) { toast(`Couldn't import file: ${err.message}`, true); }
});
const importInput = $("#importInput");
const autosize = () => { importInput.style.height = "auto"; importInput.style.height = `${Math.min(160, importInput.scrollHeight + 2)}px`; };
importInput.addEventListener("input", autosize);
importInput.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#importForm").requestSubmit(); } });
$("#importForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const ok = await importLinks(importInput.value);
  if (ok) { importInput.value = ""; autosize(); }
});
window.addEventListener("afterprint", () => { if (state.printing) { state.printing = false; render(); } });

// drag and drop links onto the page
let dragDepth = 0;
document.addEventListener("dragenter", (e) => { if ([...e.dataTransfer.types].some((t) => t === "text/uri-list" || t === "text/plain")) { dragDepth++; document.body.classList.add("dragging"); } });
document.addEventListener("dragleave", () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) document.body.classList.remove("dragging"); });
document.addEventListener("dragover", (e) => { if (document.body.classList.contains("dragging")) e.preventDefault(); });
document.addEventListener("drop", (e) => {
  if (!document.body.classList.contains("dragging")) return;
  e.preventDefault();
  dragDepth = 0;
  document.body.classList.remove("dragging");
  const text = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
  importLinks(text);
});

// ------------------------------------------------------------------ boot

(async function init() {
  setTheme(currentTheme());
  render();
  try {
    await refreshList();
    state.loaded = true;
    const last = localStorage.getItem("5e-sheet:lastChar");
    const pick = state.list.find((x) => x.id === last) || state.list[0];
    if (pick) await loadChar(pick.id); else render();
  } catch (e) {
    state.loaded = true;
    app.innerHTML = `<div class="welcome"><h1>Couldn't load your characters</h1><p>${esc(e.message)}</p><p>If you started the sheet with <code>python3 server.py</code>, check that it's still running, then reload this page.</p></div>`;
  }
  const where = $("#storageNote");
  if (Store.mode === "browser") {
    where.textContent = "Saved in this browser. Export to back up.";
    where.title = "Characters are stored in this browser only. Clearing site data deletes them, so export a copy now and then.";
  } else {
    where.textContent = "Saved on this computer";
    where.title = "Characters are saved as files in the characters folder next to server.py.";
  }
})();
