// Renders 5etools "entries" JSON and {@tag ...} markup into HTML.
"use strict";

const R = (() => {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const ABIL = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };

  // tag -> [5e.tools page, default source]
  const TAG_PAGES = {
    spell: ["spells.html", "PHB"], item: ["items.html", "DMG"], creature: ["bestiary.html", "MM"],
    condition: ["conditionsdiseases.html", "PHB"], disease: ["conditionsdiseases.html", "DMG"], status: ["conditionsdiseases.html", "PHB"],
    feat: ["feats.html", "PHB"], race: ["races.html", "PHB"], background: ["backgrounds.html", "PHB"],
    class: ["classes.html", "PHB"], optfeature: ["optionalfeatures.html", "PHB"], reward: ["rewards.html", "DMG"],
    action: ["actions.html", "PHB"], sense: ["senses.html", "PHB"], skill: ["skills.html", "PHB"],
    variantrule: ["variantrules.html", "DMG"], hazard: ["trapshazards.html", "DMG"], trap: ["trapshazards.html", "DMG"],
    deity: ["deities.html", "PHB"], language: ["languages.html", "PHB"], table: ["tables.html", "DMG"],
    vehicle: ["vehicles.html", "GoS"], object: ["objects.html", "DMG"], charoption: ["charcreationoptions.html", "MOT"],
    cult: ["cultsboons.html", "MTF"], boon: ["cultsboons.html", "MTF"], psionic: ["psionics.html", "UATheMysticClass"],
    itemMastery: ["itemmastery.html", "XPHB"], card: ["decks.html", "DMG"], deck: ["decks.html", "DMG"],
  };
  // pages that the sheet can import (alt-click a link to add it)
  const IMPORTABLE = new Set(["spells.html", "items.html", "bestiary.html", "feats.html", "races.html", "backgrounds.html",
    "classes.html", "optionalfeatures.html", "rewards.html", "charcreationoptions.html"]);

  const toUrl = (page, name, source) =>
    `https://5e.tools/${page}#${encodeURIComponent(name.toLowerCase()).toLowerCase()}_${encodeURIComponent(source.toLowerCase())}`;

  const ATK = { m: "Melee", r: "Ranged", mw: "Melee Weapon", rw: "Ranged Weapon", ms: "Melee Spell", rs: "Ranged Spell" };

  function renderTag(tag, text) {
    const parts = text.split("|");
    switch (tag) {
      case "b": case "bold": return `<b>${inline(text)}</b>`;
      case "i": case "italic": return `<i>${inline(text)}</i>`;
      case "u": case "underline": return `<u>${inline(text)}</u>`;
      case "s": case "strike": return `<s>${inline(text)}</s>`;
      case "sup": return `<sup>${inline(text)}</sup>`;
      case "sub": return `<sub>${inline(text)}</sub>`;
      case "code": return `<code>${esc(text)}</code>`;
      case "note": return `<span class="r-note">${inline(text)}</span>`;
      case "dice": case "damage": case "autodice": return `<span class="r-dice">${esc(parts[1] || parts[0])}</span>`;
      case "d20": case "hit": { const n = Number(parts[0]); return `<span class="r-dice">${parts[1] ? esc(parts[1]) : (n >= 0 ? "+" : "") + esc(parts[0])}</span>`; }
      case "scaledamage": case "scaledice": return `<span class="r-dice">${esc(parts[2] || parts[0])}</span>`;
      case "dc": return `DC ${esc(parts[1] || parts[0])}`;
      case "dcYourSpellSave": return parts[0] ? esc(parts[0]) : "your spell save DC";
      case "hitYourSpellAttack": return parts[0] ? esc(parts[0]) : "your spell attack modifier";
      case "chance": return esc(parts[1] || `${parts[0]} percent`);
      case "recharge": return `(Recharge ${parts[0] ? esc(parts[0]) + (parts[0] === "6" ? "" : "–6") : "6"})`;
      case "h": return "<i>Hit:</i> ";
      case "m": return "<i>Miss:</i> ";
      case "hom": return "<i>Hit or Miss:</i> ";
      case "atk": return `<i>${parts[0].split(",").map((a) => ATK[a] || a).join(" or ")} Attack:</i>`;
      case "atkr": return `<i>${parts[0].split(",").map((a) => ATK[a] || a).join(" or ")} Attack Roll:</i>`;
      case "actSave": return `<i>${ABIL[parts[0]] || esc(parts[0])} Saving Throw:</i>`;
      case "actSaveFail": return parts[0] ? `<i>${esc(parts[0])} Failure:</i>` : "<i>Failure:</i>";
      case "actSaveSuccess": return "<i>Success:</i>";
      case "actSaveSuccessOrFail": return "<i>Failure or Success:</i>";
      case "actTrigger": return "<i>Trigger:</i>";
      case "actResponse": return "<i>Response:</i>";
      case "5etools": case "filter": case "link": case "loader": case "book": case "adventure": case "quickref": case "area":
        return inline(parts[0]);
      case "footnote": return inline(parts[0]);
      case "classFeature": return inline(parts[5] || parts[0]);
      case "subclassFeature": return inline(parts[7] || parts[0]);
      case "subclass": return inline(parts[4] || parts[0]);
      default: {
        const map = TAG_PAGES[tag];
        const display = parts[2] || parts[0];
        if (!map) return inline(display);
        const source = parts[1] || map[1];
        let name = parts[0];
        if (tag === "creature") name = name.replace(/\s*\(.*\)$/, "") || name;
        const url = toUrl(map[0], name, source);
        const imp = IMPORTABLE.has(map[0]);
        return `<a class="r-link" href="${esc(url)}" target="_blank" rel="noopener"${imp ? ` data-import="${esc(url)}" title="Opens on 5e.tools. Alt-click to add to this sheet."` : ""}>${inline(display)}</a>`;
      }
    }
  }

  // Parse {@tag text} with nesting.
  function inline(str) {
    str = String(str ?? "");
    let out = "";
    let i = 0;
    while (i < str.length) {
      const start = str.indexOf("{@", i);
      if (start === -1) { out += esc(str.slice(i)); break; }
      out += esc(str.slice(i, start));
      let depth = 0, j = start;
      for (; j < str.length; j++) {
        if (str[j] === "{") depth++;
        else if (str[j] === "}") { depth--; if (depth === 0) break; }
      }
      const inner = str.slice(start + 2, j);
      const sp = inner.search(/\s/);
      const tag = sp === -1 ? inner : inner.slice(0, sp);
      const text = sp === -1 ? "" : inner.slice(sp + 1);
      out += renderTag(tag, text);
      i = j + 1;
    }
    return out;
  }

  // Plain text (no HTML) version of tagged strings.
  function plain(str) {
    const d = document.createElement("div");
    d.innerHTML = inline(str);
    return d.textContent;
  }

  function cell(c) {
    if (c == null) return "";
    if (typeof c === "object" && c.type === "cell") {
      if (c.roll) {
        if (c.roll.exact != null) return esc(c.roll.exact);
        return `${esc(c.roll.min)}–${esc(c.roll.max)}`;
      }
      return entry(c.entry);
    }
    return entry(c);
  }

  function entries(list, depth = 0) {
    return (list || []).map((e) => entry(e, depth)).join("");
  }

  function entry(e, depth = 0) {
    if (e == null) return "";
    if (typeof e === "string") return `<p>${inline(e)}</p>`;
    if (typeof e === "number") return `<p>${e}</p>`;
    if (Array.isArray(e)) return entries(e, depth);
    const name = e.name ? inline(e.name) : "";
    switch (e.type) {
      case undefined: case "entries": case "section": case "variantInner": case "variantSub": case "optfeature": {
        const body = entries(e.entries, depth + 1);
        if (!name) return body;
        if (depth >= 1) {
          const list = e.entries || [];
          if (typeof list[0] === "string") {
            return `<div class="r-sub"><p><b class="r-inline-head">${name}.</b> ${inline(list[0])}</p>${entries(list.slice(1), depth + 1)}</div>`;
          }
          return `<div class="r-sub"><p><b class="r-inline-head">${name}.</b></p>${body}</div>`;
        }
        return `<div class="r-block"><h5>${name}</h5>${body}</div>`;
      }
      case "inset": case "insetReadaloud": case "variant":
        return `<aside class="r-inset">${name ? `<h5>${e.type === "variant" ? "Variant: " : ""}${name}</h5>` : ""}${entries(e.entries, depth + 1)}</aside>`;
      case "quote":
        return `<blockquote class="r-quote">${entries(e.entries, depth + 1)}${e.by ? `<footer>— ${inline(e.by)}${e.from ? `, <i>${inline(e.from)}</i>` : ""}</footer>` : ""}</blockquote>`;
      case "list": {
        const cls = /hang|notitle/.test(e.style || "") ? "r-list r-list-hang" : "r-list";
        return `${name ? `<h5>${name}</h5>` : ""}<ul class="${cls}">${(e.items || []).map((it) => `<li>${listItem(it)}</li>`).join("")}</ul>`;
      }
      case "item": case "itemSub": case "itemSpell":
        return `<p>${listItem(e)}</p>`;
      case "table": {
        const head = (e.colLabels || []).map((c) => `<th>${inline(c)}</th>`).join("");
        const rows = (e.rows || []).map((r) => {
          const cells = Array.isArray(r) ? r : (r.row || []);
          return `<tr>${cells.map((c) => `<td>${cell(c).replace(/^<p>|<\/p>$/g, "")}</td>`).join("")}</tr>`;
        }).join("");
        return `<div class="r-table-wrap"><table class="r-table">${e.caption ? `<caption>${inline(e.caption)}</caption>` : ""}${head ? `<thead><tr>${head}</tr></thead>` : ""}<tbody>${rows}</tbody></table></div>`;
      }
      case "tableGroup":
        return entries(e.tables, depth);
      case "options":
        return entries(e.entries, depth);
      case "refOptionalfeature": {
        const [n, s] = String(e.optionalfeature || "").split("|");
        return `<p>• ${renderTag("optfeature", `${n}|${s || "PHB"}`)}</p>`;
      }
      case "refFeat": {
        const [n, s] = String(e.feat || "").split("|");
        return `<p>• ${renderTag("feat", `${n}|${s || "PHB"}`)}</p>`;
      }
      case "refClassFeature": case "refSubclassFeature":
        return `<p><b>${inline(String(e.classFeature || e.subclassFeature || "").split("|")[0])}</b></p>`;
      case "abilityDc":
        return `<p class="r-formula"><b>${name} save DC</b> = 8 + your proficiency bonus + your ${(e.attributes || []).map((a) => ABIL[a] || a).join(" or ")} modifier</p>`;
      case "abilityAttackMod":
        return `<p class="r-formula"><b>${name} attack modifier</b> = your proficiency bonus + your ${(e.attributes || []).map((a) => ABIL[a] || a).join(" or ")} modifier</p>`;
      case "abilityGeneric":
        return `<p class="r-formula">${name ? `<b>${name}</b> = ` : ""}${inline(e.text)}${e.attributes ? " " + e.attributes.map((a) => ABIL[a] || a).join(" or ") : ""}</p>`;
      case "inline": case "inlineBlock":
        return `<p>${(e.entries || []).map((x) => (typeof x === "string" ? inline(x) : entry(x).replace(/^<p>|<\/p>$/g, ""))).join("")}</p>`;
      case "link":
        return esc(e.text);
      case "dice":
        return `<span class="r-dice">${esc((e.toRoll || []).map((d) => `${d.number}d${d.faces}${d.modifier ? (d.modifier > 0 ? "+" : "") + d.modifier : ""}`).join("+"))}</span>`;
      case "bonus": return `${e.value >= 0 ? "+" : ""}${e.value}`;
      case "bonusSpeed": return `${e.value >= 0 ? "+" : ""}${e.value} ft.`;
      case "hr": return "<hr>";
      case "statblock": case "statblockInline":
        return `<p>${renderTag(e.tag || "creature", `${e.name || (e.data && e.data.name) || ""}|${e.source || ""}`)}</p>`;
      case "spellcasting":
        return spellcasting(e);
      case "image": case "gallery": case "homebrew": case "wrapper":
        return "";
      case "flowchart":
        return entries(e.blocks, depth);
      case "flowBlock":
        return `<aside class="r-inset">${name ? `<h5>${name}</h5>` : ""}${entries(e.entries, depth + 1)}</aside>`;
      default:
        if (e.entries) return `${name ? `<h5>${name}</h5>` : ""}${entries(e.entries, depth + 1)}`;
        if (e.entry) return entry(e.entry, depth);
        return "";
    }
  }

  function listItem(it) {
    if (typeof it === "string") return inline(it);
    if (it && (it.type === "item" || it.type === "itemSub" || it.type === "itemSpell")) {
      const body = it.entry != null ? inline(it.entry) : (it.entries || []).map((x) => (typeof x === "string" ? inline(x) : entry(x))).join(" ");
      return `${it.name ? `<b class="r-inline-head">${inline(it.name)}</b> ` : ""}${body}`;
    }
    return entry(it).replace(/^<p>|<\/p>$/g, "");
  }

  function spellList(arr) { return (arr || []).map((s) => inline(s)).join(", "); }

  function spellcasting(e) {
    let html = `<div class="r-sub"><p><b class="r-inline-head">${inline(e.name || "Spellcasting")}.</b></p>${entries(e.headerEntries, 2)}`;
    if (e.will) html += `<p>At will: ${spellList(e.will)}</p>`;
    if (e.daily) for (const [k, v] of Object.entries(e.daily)) html += `<p>${k.replace("e", "")}/day${k.endsWith("e") ? " each" : ""}: ${spellList(v)}</p>`;
    if (e.spells) for (const [lvl, v] of Object.entries(e.spells)) {
      html += `<p>${lvl === "0" ? "Cantrips (at will)" : `Level ${lvl}${v.slots != null ? ` (${v.slots} slots)` : ""}`}: ${spellList(v.spells)}</p>`;
    }
    html += entries(e.footerEntries, 2);
    return html + "</div>";
  }

  return { esc, inline, plain, entry, entries, toUrl, TAG_PAGES, ABIL };
})();
