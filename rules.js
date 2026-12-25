// Character model, 5e.tools import mapping, and derived calculations.
"use strict";

const Rules = (() => {
  const ABILS = ["str", "dex", "con", "int", "wis", "cha"];
  const ABIL_NAMES = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
  const SKILLS = [
    ["acrobatics", "dex"], ["animal handling", "wis"], ["arcana", "int"], ["athletics", "str"], ["deception", "cha"],
    ["history", "int"], ["insight", "wis"], ["intimidation", "cha"], ["investigation", "int"], ["medicine", "wis"],
    ["nature", "int"], ["perception", "wis"], ["performance", "cha"], ["persuasion", "cha"], ["religion", "int"],
    ["sleight of hand", "dex"], ["stealth", "dex"], ["survival", "wis"],
  ];
  const SCHOOLS = { A: "Abjuration", C: "Conjuration", D: "Divination", E: "Enchantment", V: "Evocation", I: "Illusion", N: "Necromancy", T: "Transmutation" };
  const DMG = { A: "acid", B: "bludgeoning", C: "cold", F: "fire", O: "force", L: "lightning", N: "necrotic", P: "piercing", I: "poison", Y: "psychic", R: "radiant", S: "slashing", T: "thunder" };
  const ITEM_TYPES = {
    M: "Melee weapon", R: "Ranged weapon", A: "Ammunition", AF: "Ammunition", LA: "Light armor", MA: "Medium armor", HA: "Heavy armor",
    S: "Shield", G: "Adventuring gear", AT: "Artisan's tools", T: "Tools", GS: "Gaming set", INS: "Instrument", P: "Potion",
    RG: "Ring", RD: "Rod", SC: "Scroll", WD: "Wand", ST: "Staff", $: "Treasure", $A: "Art object", $G: "Gemstone", $C: "Coins",
    MNT: "Mount", VEH: "Vehicle", FD: "Food and drink", TAH: "Tack and harness", SCF: "Spellcasting focus", OTH: "Other",
    EXP: "Explosive", TG: "Trade good", GV: "Generic variant", SHP: "Vessel", AIR: "Vehicle", SPC: "Vehicle", TB: "Trade bar",
  };
  const PROPS = { A: "Ammunition", AF: "Ammunition", BF: "Burst fire", F: "Finesse", H: "Heavy", L: "Light", LD: "Loading",
    R: "Reach", RLD: "Reload", S: "Special", T: "Thrown", "2H": "Two-handed", V: "Versatile" };
  const SLOT_TABLE = [[], [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2],
    [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
    [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1]];
  const PACT = [null, [1, 1], [2, 1], [2, 2], [2, 2], [2, 3], [2, 3], [2, 4], [2, 4], [2, 5], [2, 5], [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [4, 5], [4, 5], [4, 5], [4, 5]];

  const uid = () => Math.random().toString(36).slice(2, 10);
  const mod = (score) => Math.floor((Number(score || 0) - 10) / 2);
  const fmt = (n) => (n >= 0 ? `+${n}` : `${n}`);
  const typeCode = (t) => String(t || "").split("|")[0];
  const stripTags = (s) => String(s ?? "").replace(/\{@\w+ ([^}|]*)(?:\|[^}]*)?\}/g, "$1");
  const titleCase = (s) => String(s).replace(/\b\w/g, (c) => c.toUpperCase()).replace(/(?!^)\b(Of|And|The|A|An|In|On|With)\b/g, (w) => w.toLowerCase());
  const num = (v) => { const n = parseInt(String(v ?? "").replace(/[^-\d]/g, ""), 10); return isNaN(n) ? 0 : n; };

  function newCharacter() {
    const abilities = {};
    ABILS.forEach((a) => (abilities[a] = { base: 10, bonus: 0 }));
    return {
      version: 1, name: "", player: "", alignment: "", xp: 0, inspiration: false,
      abilities, classes: [], species: null, background: null, feats: [], features: [], spells: [], spellPool: [], inventory: [], companions: [],
      attacks: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, skills: {}, saves: {},
      hp: { current: null, temp: 0, maxOverride: null, bonus: 0 }, acOverride: null, acBonus: 0, speedOverride: null, initBonus: 0,
      hitDiceUsed: {}, deathSaves: { s: 0, f: 0 }, slotsUsed: {}, pactUsed: 0,
      trackers: [], conditions: [], exhaustion: 0, concentration: "",
      extraProficiencies: "", extraLanguages: "", dismissedHints: [], imports: [],
      notes: { personality: "", ideals: "", bonds: "", flaws: "", appearance: "", backstory: "", allies: "", other: "" },
    };
  }

  // ------------------------------------------------------------------ imports

  function normalizeItem(e, url) {
    const t = typeCode(e.type);
    return {
      uid: uid(), name: e.name, source: e.source, url, qty: Number(e.quantity) || 1,
      weight: Number(e.weight) || 0, value: Number(e.value) || 0, rarity: e.rarity && e.rarity !== "none" ? e.rarity : "",
      type: t, typeName: e.wondrous ? "Wondrous item" : (ITEM_TYPES[t] || (e.weapon ? "Weapon" : e.armor ? "Armor" : "Item")),
      weapon: !!(e.weapon || t === "M" || t === "R"), armor: ["LA", "MA", "HA"].includes(t), shield: t === "S",
      ac: Number(e.ac) || 0, dmg1: e.dmg1 || "", dmg2: e.dmg2 || "", dmgType: e.dmgType || "", range: e.range || "",
      properties: (e.property || []).map((p) => typeCode(typeof p === "string" ? p : p.uid || p.property)),
      mastery: (e.mastery || []).map((m) => typeCode(typeof m === "string" ? m : m.uid)),
      weaponCategory: e.weaponCategory || "", baseName: e._baseName || e.name,
      bonusWeapon: num(e.bonusWeapon), bonusWeaponAttack: num(e.bonusWeaponAttack), bonusWeaponDamage: num(e.bonusWeaponDamage),
      bonusAc: num(e.bonusAc), bonusSavingThrow: num(e.bonusSavingThrow),
      reqAttune: e.reqAttune ? (e.reqAttune === true ? "Requires attunement" : `Requires attunement ${stripTags(e.reqAttune)}`) : "",
      strength: e.strength || "", stealth: !!e.stealth,
      charges: chargeCount(e.charges), chargesUsed: 0, recharge: e.recharge || "",
      rechargeAmount: e.rechargeAmount != null ? stripTags(e.rechargeAmount) : "",
      entries: e.entries || [], equipped: false, attuned: false, notes: "",
    };
  }

  function normalizeSpell(e, url) {
    const keep = ["name", "source", "level", "school", "time", "range", "components", "duration", "meta", "entries", "entriesHigherLevel"];
    const s = { uid: uid(), url, prepared: false };
    keep.forEach((k) => { if (e[k] != null) s[k] = e[k]; });
    return s;
  }

  function simple(e, url, kind) {
    return { uid: uid(), kind, name: e.name, source: e.source, url, entries: e.entries || [],
      ability: e.ability, skillProficiencies: e.skillProficiencies, languageProficiencies: e.languageProficiencies,
      toolProficiencies: e.toolProficiencies, armorProficiencies: e.armorProficiencies, weaponProficiencies: e.weaponProficiencies,
      featureType: e.featureType, category: e.category, prerequisite: e.prerequisite };
  }

  // Returns { message, followUps: [{page,name,source,note}] }
  function applyImport(c, r, note) {
    const e = r.entry;
    const url = r.url;
    const followUps = [];
    const label = `${e.name}`;
    c.imports.unshift({ url, name: e.name, kind: r.kind, at: Date.now() });
    c.imports = c.imports.slice(0, 50);

    switch (r.kind) {
      case "spell": {
        if (c.spells.some((s) => s.name === e.name && s.source === e.source)) return { message: `${label} is already in your spells.` };
        c.spells.push(normalizeSpell(e, url));
        return { message: `Added spell: ${label}`, tab: "spells" };
      }
      case "item": {
        const ex = c.inventory.find((i) => i.name === e.name && i.source === e.source);
        if (ex) { ex.qty += 1; return { message: `${label}: quantity now ${ex.qty}`, tab: "inventory" }; }
        c.inventory.push(normalizeItem(e, url));
        return { message: `Added item: ${label}`, tab: "inventory" };
      }
      case "race": {
        c.species = Object.assign(simple(e, url, "species"), {
          speed: e.speed, size: e.size, darkvision: e.darkvision, resist: e.resist, creatureTypes: e.creatureTypes, feats: e.feats,
          additionalSpells: e.additionalSpells,
        });
        return { message: `Species set to ${label}`, tab: "features" };
      }
      case "background": {
        c.background = Object.assign(simple(e, url, "background"), { feats: e.feats, startingEquipment: e.startingEquipment });
        (e.feats || []).forEach((obj) => Object.keys(obj).forEach((k) => {
          if (obj[k] !== true || k.startsWith("any")) return;
          const [nm, src] = k.split("|");
          const [base, detail] = nm.split(";").map((s) => s.trim());
          followUps.push({ page: "feats.html", name: base, source: src || "PHB", note: detail ? titleCase(detail) : "", from: e.name });
        }));
        return { message: `Background set to ${label}`, followUps, tab: "features" };
      }
      case "feat": {
        const fullName = note ? `${e.name} (${note})` : e.name;
        if (c.feats.some((f) => f.displayName === fullName && f.source === e.source)) return { message: `${fullName} is already on your sheet.` };
        c.feats.push(Object.assign(simple(e, url, "feat"), { displayName: fullName, from: r._from || "" }));
        return { message: `Added feat: ${fullName}`, tab: "features" };
      }
      case "optionalfeature": case "reward": case "charoption": {
        if (c.features.some((f) => f.name === e.name && f.source === e.source)) return { message: `${label} is already on your sheet.` };
        c.features.push(simple(e, url, r.kind));
        return { message: `Added feature: ${label}`, tab: "features" };
      }
      case "monster": {
        c.companions.push({ uid: uid(), name: e.name, source: e.source, url, entry: e, hp: null, notes: "" });
        return { message: `Added companion: ${label}`, tab: "companions" };
      }
      case "class": {
        let cls = c.classes.find((k) => k.name === e.name && k.source === e.source);
        if (cls) {
          if (r.subclass) { cls.subclass = r.subclass; return { message: `${e.name} subclass set to ${r.subclass.name}`, tab: "features" }; }
          return { message: `${label} is already on your sheet. Change its level in the header.` };
        }
        cls = Object.assign({ uid: uid(), url, level: 1 }, e, { features: r.features, subclasses: r.subclasses, subclass: r.subclass || null });
        c.classes.push(cls);
        return { message: `Added class: ${label}${r.subclass ? ` (${r.subclass.name})` : ""}`, tab: "features" };
      }
      default:
        return { message: `Imported ${label}` };
    }
  }

  // ------------------------------------------------------------------ helpers for derived values

  function totalLevel(c) { return c.classes.reduce((s, k) => s + (Number(k.level) || 0), 0); }
  function profBonus(c) { return 2 + Math.floor((Math.max(1, totalLevel(c)) - 1) / 4); }

  function abilitySources(c) {
    // fixed (non-choice) ability bonuses from species, background, feats
    const out = [];
    const add = (src, label) => {
      if (!src || !Array.isArray(src.ability) || src.ability.length !== 1) return;
      const a = src.ability[0];
      ABILS.forEach((k) => { if (typeof a[k] === "number") out.push({ abil: k, value: a[k], from: label }); });
    };
    add(c.species, c.species && c.species.name);
    add(c.background, c.background && c.background.name);
    c.feats.forEach((f) => add(f, f.displayName || f.name));
    return out;
  }

  function abilities(c) {
    const src = abilitySources(c);
    const out = {};
    ABILS.forEach((a) => {
      const auto = src.filter((s) => s.abil === a).reduce((s, x) => s + x.value, 0);
      const total = Number(c.abilities[a].base || 0) + auto + Number(c.abilities[a].bonus || 0);
      out[a] = { total, mod: mod(total), auto, autoFrom: src.filter((s) => s.abil === a).map((s) => `${fmt(s.value)} ${s.from}`) };
    });
    return out;
  }

  function sourcesWithProfs(c) {
    const list = [];
    if (c.species) list.push(c.species);
    if (c.background) list.push(c.background);
    c.feats.forEach((f) => list.push(f));
    c.features.forEach((f) => list.push(f));
    return list;
  }

  function autoSkills(c) {
    const out = {};
    sourcesWithProfs(c).forEach((s) => {
      (s.skillProficiencies || []).slice(0, 1).forEach((obj) => Object.keys(obj).forEach((k) => {
        if (obj[k] === true && SKILLS.some(([n]) => n === k)) out[k] = Math.max(out[k] || 0, 1);
      }));
    });
    return out;
  }

  function hasFeature(c, name) {
    name = name.toLowerCase();
    return c.classes.some((k) => k.features.some((f) => f.level <= k.level && f.name.toLowerCase() === name) ||
      (k.subclass && k.subclass.features.some((f) => f.level <= k.level && f.name.toLowerCase() === name))) ||
      c.feats.some((f) => f.name.toLowerCase() === name) ||
      (c.species && c.species.entries.some((e) => e && e.name && e.name.toLowerCase() === name));
  }

  function profLists(c) {
    const armor = new Set(), weapons = new Set(), tools = new Set(), langs = new Set();
    const addKeys = (arr, set, kind) => (arr || []).slice(0, 1).forEach((obj) => Object.keys(obj).forEach((k) => {
      if (obj[k] === true && !k.startsWith("any") && k !== "choose") set.add(titleCase(k.split("|")[0]));
    }));
    c.classes.forEach((k, i) => {
      const p = i === 0 ? (k.startingProficiencies || {}) : ((k.multiclassing || {}).proficienciesGained || {});
      (p.armor || []).forEach((a) => armor.add(titleCase(stripTags(typeof a === "string" ? a : a.proficiency || ""))));
      (p.weapons || []).forEach((a) => weapons.add(titleCase(stripTags(typeof a === "string" ? a : a.proficiency || ""))));
      (p.tools || []).forEach((a) => tools.add(stripTags(typeof a === "string" ? a : a.proficiency || "")));
    });
    sourcesWithProfs(c).forEach((s) => {
      addKeys(s.armorProficiencies, armor); addKeys(s.weaponProficiencies, weapons);
      addKeys(s.toolProficiencies, tools); addKeys(s.languageProficiencies, langs);
    });
    const clean = (set) => [...set].filter(Boolean).map((s) => s.replace(/^Shield$/, "Shields"));
    return { armor: clean(armor), weapons: clean(weapons), tools: clean(tools), languages: clean(langs) };
  }

  function isWeaponProficient(c, item, profs) {
    const w = profs.weapons.map((x) => x.toLowerCase());
    if (item.weaponCategory && w.some((x) => x.startsWith(item.weaponCategory))) return true;
    const base = (item.baseName || item.name).toLowerCase();
    return w.some((x) => x.includes(base) || base.includes(x.replace(/s$/, "")));
  }

  function attacks(c, ab, pb, profs) {
    const list = [];
    c.inventory.filter((i) => i.weapon && i.equipped && i.dmg1).forEach((i) => {
      const finesse = i.properties.includes("F");
      const ranged = i.type === "R";
      let autoAbil = ranged ? "dex" : "str";
      if (finesse) autoAbil = ab.dex.mod >= ab.str.mod ? "dex" : "str";
      const autoProf = isWeaponProficient(c, i, profs);
      const abil = ABILS.includes(i.atkAbil) ? i.atkAbil : autoAbil;
      const prof = typeof i.atkProf === "boolean" ? i.atkProf : autoProf;
      const atkBonus = i.bonusWeapon + i.bonusWeaponAttack;
      const dmgBonus = i.bonusWeapon + i.bonusWeaponDamage + ab[abil].mod;
      const hit = ab[abil].mod + (prof ? pb : 0) + atkBonus;
      const dmgStr = (d) => `${d}${dmgBonus ? (dmgBonus > 0 ? " + " : " − ") + Math.abs(dmgBonus) : ""}`;
      let dmg = dmgStr(i.dmg1);
      if (i.dmg2 && i.properties.includes("V")) dmg += ` (${dmgStr(i.dmg2)} two-handed)`;
      const notes = [];
      if (i.range) notes.push(`${i.range} ft.`);
      i.properties.forEach((p) => { if (!["V"].includes(p) && PROPS[p]) notes.push(PROPS[p]); });
      if (i.mastery.length) notes.push(`Mastery: ${i.mastery.join(", ")}`);
      if (!prof) notes.push("not proficient");
      list.push({ name: i.name, hit: fmt(hit), dmg, type: DMG[i.dmgType] || i.dmgType, notes: notes.join(", "), auto: true, uid: i.uid, abil, prof, autoAbil, autoProf });
    });
    return list;
  }

  // Custom attacks: with a stat picked, the Hit box is an extra bonus on top of stat + proficiency.
  function customAttacks(c, ab, pb) {
    return c.attacks.map((a) => {
      const abil = ABILS.includes(a.abil) ? a.abil : "";
      const prof = a.prof !== false;
      return { uid: a.uid, abil, prof, hit: abil ? fmt(ab[abil].mod + (prof ? pb : 0) + num(a.hit)) : null };
    });
  }

  function armorClass(c, ab) {
    const body = c.inventory.find((i) => i.equipped && i.armor);
    const shield = c.inventory.find((i) => i.equipped && i.shield);
    let ac, how;
    if (body) {
      const dex = body.type === "LA" ? ab.dex.mod : body.type === "MA" ? Math.min(ab.dex.mod, 2) : 0;
      ac = body.ac + body.bonusAc + dex;
      how = `${body.name}${dex ? ` ${fmt(dex)} Dex` : ""}`;
    } else if (c.classes.some((k) => k.name === "Barbarian") && hasFeature(c, "Unarmored Defense")) {
      ac = 10 + ab.dex.mod + ab.con.mod; how = "Unarmored Defense (Dex + Con)";
    } else if (c.classes.some((k) => k.name === "Monk") && hasFeature(c, "Unarmored Defense") && !shield) {
      ac = 10 + ab.dex.mod + ab.wis.mod; how = "Unarmored Defense (Dex + Wis)";
    } else {
      ac = 10 + ab.dex.mod; how = "10 + Dex";
    }
    if (shield) { ac += (shield.ac || 2) + shield.bonusAc; how += `, ${shield.name}`; }
    c.inventory.filter((i) => i.equipped && !i.armor && !i.shield && i.bonusAc && (!i.reqAttune || i.attuned)).forEach((i) => {
      ac += i.bonusAc; how += `, ${i.name}`;
    });
    const defense = c.feats.find((f) => f.name === "Defense") || c.features.find((f) => f.name === "Defense");
    if (defense && body) { ac += 1; how += ", Defense"; }
    ac += Number(c.acBonus || 0);
    return { ac, how };
  }

  function hpMax(c, ab) {
    if (!c.classes.length) return 0;
    let hp = 0;
    c.classes.forEach((k, i) => {
      const faces = (k.hd && k.hd.faces) || 8;
      for (let lvl = 1; lvl <= (Number(k.level) || 0); lvl++) {
        hp += (i === 0 && lvl === 1 ? faces : faces / 2 + 1) + ab.con.mod;
      }
    });
    const tl = totalLevel(c);
    if (hasFeature(c, "Dwarven Toughness")) hp += tl;
    if (c.feats.some((f) => f.name === "Tough")) hp += 2 * tl;
    return Math.max(1, hp + Number(c.hp.bonus || 0));
  }

  // Which class's spell list a caster uses (Eldritch Knight and Arcane Trickster use Wizard's).
  function spellListClass(k, src) {
    if (src !== k.subclass) return k.name;
    const txt = JSON.stringify(k.subclass.additionalSpells || []);
    const m = /class=([A-Za-z ]+)/.exec(txt);
    return m ? m[1].trim() : k.name;
  }

  // Highest slot level for one class on its own.
  function singleCasterLevel(prog, lvl, classic) {
    if (prog === "full") return lvl;
    if (prog === "artificer") return Math.ceil(lvl / 2);
    if (prog === "1/2") return classic && lvl < 2 ? 0 : Math.ceil(lvl / 2);
    if (prog === "1/3") return lvl < 3 ? 0 : Math.ceil(lvl / 3);
    return 0;
  }

  function spellcasting(c, ab, pb) {
    const casters = [];
    let casterLevel = 0, casterClasses = 0, pact = null;
    const multi = c.classes.length > 1;
    c.classes.forEach((k) => {
      const lvl = Number(k.level) || 0;
      let src = null;
      if (k.casterProgression) src = k;
      else if (k.subclass && k.subclass.casterProgression) src = k.subclass;
      if (!src) return;
      const abil = src.spellcastingAbility;
      const prog = src.casterProgression;
      const idx = Math.min(20, Math.max(1, lvl)) - 1;
      casters.push({
        name: k.subclass && src === k.subclass ? `${k.name} (${k.subclass.shortName || k.subclass.name})` : k.name,
        abil, dc: abil ? 8 + pb + ab[abil].mod : null, atk: abil ? fmt(pb + ab[abil].mod) : null,
        cantrips: src.cantripProgression ? src.cantripProgression[idx] : null,
        prepared: src.preparedSpellsProgression ? src.preparedSpellsProgression[idx] : null,
        known: src.spellsKnownProgression ? src.spellsKnownProgression[idx] : null,
        classUid: k.uid, listClass: spellListClass(k, src), listSource: k.source, subclass: k.subclass,
        maxLevel: prog === "pact" ? (PACT[Math.min(20, Math.max(1, lvl))] || [0, 0])[1] : (SLOT_TABLE[Math.min(20, singleCasterLevel(prog, lvl, (k.edition || "classic") !== "one"))] || []).length,
      });
      const classic = (k.edition || "classic") !== "one";
      if (prog === "pact") { pact = PACT[Math.min(20, Math.max(1, lvl))]; return; }
      casterClasses++;
      if (prog === "full") casterLevel += lvl;
      else if (prog === "artificer") casterLevel += Math.ceil(lvl / 2);
      else if (prog === "1/2") {
        if (multi) casterLevel += classic ? Math.floor(lvl / 2) : Math.ceil(lvl / 2);
        else casterLevel += classic && lvl < 2 ? 0 : Math.ceil(lvl / 2);
      } else if (prog === "1/3") casterLevel += multi ? Math.floor(lvl / 3) : (lvl < 3 ? 0 : Math.ceil(lvl / 3));
    });
    const slots = SLOT_TABLE[Math.min(20, casterLevel)] || [];
    const maxLevel = Math.max(slots.length, pact ? pact[1] : 0);
    return { casters, slots, pact, maxLevel };
  }

  // ------------------------------------------------------------------ pending choices

  const FEAT_CATS = { G: "General", O: "Origin", FS: "Fighting Style", EB: "Epic Boon" };
  const Rules_catName = (c) => (Array.isArray(c) ? c : [c]).map((x) => FEAT_CATS[x] || x).join(" or ");

  function choiceText(arr, noun) {
    const out = [];
    (arr || []).forEach((obj) => {
      if (obj.choose) {
        const ch = obj.choose;
        if (ch.weighted) {
          const w = ch.weighted.weights || [];
          const from = (ch.weighted.from || []).map((a) => a.toUpperCase()).join(", ");
          out.push(w.length === 2 ? `+${w[0]} to one and +${w[1]} to another of ${from}` : `+${w[0]} to each of ${from}`);
        } else {
          const cnt = ch.count || 1;
          out.push(`${cnt} ${cnt === 1 ? noun.replace(/s$/, "") : noun} from ${(ch.from || []).map((f) => titleCase(typeof f === "string" ? f.split("|")[0] : f.name || "")).join(", ")}${ch.amount ? ` (+${ch.amount})` : ""}`);
        }
      }
      Object.keys(obj).forEach((k) => {
        if (k === "any" || k.startsWith("any")) {
          const n = typeof obj[k] === "number" ? obj[k] : (obj[k] && obj[k].count) || 1;
          const NAMES = { anyStandard: "standard language", anyExotic: "exotic language", anyLanguage: "language", anyArtisansTool: "type of artisan's tools",
            anyGamingSet: "gaming set", anyMusicalInstrument: "musical instrument", anyTool: "tool", anySkill: "skill", anyWeapon: "weapon" };
          let what = NAMES[k] || noun.replace(/s$/, "");
          if (k === "anyFromCategory") what = `feat from the ${Rules_catName(obj[k].category)} category`;
          if (n > 1 && !what.endsWith("s")) what = what.replace(/^type of/, "types of") + (what.startsWith("type") ? "" : "s");
          out.push(`${n} ${what} of your choice`);
        }
      });
    });
    return out;
  }

  function hints(c) {
    const list = [];
    const push = (id, from, text) => { if (!c.dismissedHints.includes(id)) list.push({ id, from, text }); };
    c.classes.forEach((k, i) => {
      const p = i === 0 ? (k.startingProficiencies || {}) : ((k.multiclassing || {}).proficienciesGained || {});
      choiceText(p.skills, "skills").forEach((t, j) => push(`${k.uid}-skills-${j}`, k.name, `Choose ${t}.`));
      const scLevel = ((k.features || []).find((f) => f.gainSubclassFeature) || {}).level || 3;
      if (k.level >= scLevel && !k.subclass && (k.subclasses || []).length) push(`${k.uid}-subclass`, k.name, `Choose a ${k.subclassTitle || "subclass"} (pick it in the Features tab, or paste a 5e.tools subclass link).`);
    });
    sourcesWithProfs(c).forEach((s) => {
      const tag = s.uid;
      if (Array.isArray(s.ability) && (s.ability.length > 1 || s.ability.some((a) => a.choose))) {
        if (s.ability.length > 1) {
          push(`${tag}-abil`, s.displayName || s.name, `Ability scores: ${s.ability.map((a) => choiceText([a], "abilities").concat(ABILS.filter((x) => typeof a[x] === "number").map((x) => `+${a[x]} ${x.toUpperCase()}`)).join(" and ")).join(", or ")}. Add these in the bonus fields under your ability scores.`);
        } else {
          choiceText(s.ability, "abilities").forEach((t, j) => push(`${tag}-abil-${j}`, s.displayName || s.name, `Ability scores: ${t}. Add these in the bonus fields under your ability scores.`));
        }
      }
      choiceText(s.skillProficiencies, "skills").forEach((t, j) => push(`${tag}-sk-${j}`, s.displayName || s.name, `Choose ${t}.`));
      choiceText(s.languageProficiencies, "languages").forEach((t, j) => push(`${tag}-lang-${j}`, s.displayName || s.name, `Choose ${t}.`));
      choiceText(s.toolProficiencies, "tools").forEach((t, j) => push(`${tag}-tool-${j}`, s.displayName || s.name, `Choose ${t}.`));
      choiceText(s.feats, "feat").forEach((t, j) => push(`${tag}-feat-${j}`, s.displayName || s.name, `Choose ${t}, then paste its 5e.tools link.`));
    });
    return list;
  }

  // ------------------------------------------------------------------ all derived values

  function derive(c) {
    const ab = abilities(c);
    const pb = profBonus(c);
    const level = totalLevel(c);
    const profs = profLists(c);
    const autoSk = autoSkills(c);
    const saveProfs = new Set((c.classes[0] && c.classes[0].proficiency) || []);
    const saves = {};
    const saveItemBonus = c.inventory.filter((i) => i.equipped && i.bonusSavingThrow && (!i.reqAttune || i.attuned)).reduce((s, i) => s + i.bonusSavingThrow, 0);
    ABILS.forEach((a) => {
      const p = c.saves[a] != null ? c.saves[a] : (saveProfs.has(a) ? 1 : 0);
      saves[a] = { prof: p, auto: saveProfs.has(a), value: ab[a].mod + (p ? pb : 0) + saveItemBonus };
    });
    const skills = {};
    SKILLS.forEach(([s, a]) => {
      const p = c.skills[s] != null ? c.skills[s] : (autoSk[s] || 0);
      skills[s] = { abil: a, prof: p, auto: autoSk[s] || 0, value: ab[a].mod + Math.floor(p * pb) };
    });
    let init = ab.dex.mod + Number(c.initBonus || 0);
    const alert = c.feats.find((f) => f.name === "Alert");
    if (alert) init += alert.source === "XPHB" ? pb : 5;
    const ac = armorClass(c, ab);
    const sp = c.species && c.species.speed;
    let speed = typeof sp === "number" ? sp : (sp && (typeof sp.walk === "number" ? sp.walk : 30)) || 30;
    const otherSpeeds = sp && typeof sp === "object" ? Object.entries(sp).filter(([k, v]) => k !== "walk" && (typeof v === "number" || v === true)).map(([k, v]) => `${k} ${v === true ? speed : v} ft.`) : [];
    const max = hpMax(c, ab);
    const sc = spellcasting(c, ab, pb);
    const weight = c.inventory.reduce((s, i) => s + (Number(i.weight) || 0) * (Number(i.qty) || 0), 0);
    const coins = Object.values(c.currency).reduce((s, n) => s + (Number(n) || 0), 0);
    const hitDice = {};
    c.classes.forEach((k) => { const f = (k.hd && k.hd.faces) || 8; hitDice[f] = (hitDice[f] || 0) + (Number(k.level) || 0); });
    return {
      ab, pb, level, profs, saves, skills, init, ac, speed, otherSpeeds, hpMax: max, sc, hitDice,
      attacks: attacks(c, ab, pb, profs), customAttacks: customAttacks(c, ab, pb), passive: 10 + skills.perception.value,
      passiveInv: 10 + skills.investigation.value, passiveIns: 10 + skills.insight.value,
      weight, coinWeight: coins / 50, capacity: ab.str.total * 15, hints: hints(c),
      attuned: c.inventory.filter((i) => i.attuned).length,
    };
  }

  // ------------------------------------------------------------------ formatting

  function spellLevelSchool(s) {
    const sch = SCHOOLS[s.school] || s.school || "";
    if (!s.level) return `${sch} cantrip`;
    const ord = ["", "1st", "2nd", "3rd"][s.level] || `${s.level}th`;
    return `${ord}-level ${sch.toLowerCase()}`;
  }
  function spellTime(s, short) {
    return (s.time || []).map((t) => `${t.number} ${t.unit === "bonus" ? "bonus action" : t.unit}${t.number > 1 && t.unit !== "bonus" ? "s" : ""}${t.condition && !short ? `, ${stripTags(t.condition)}` : ""}`).join(" or ");
  }
  function spellRange(s) {
    const r = s.range || {};
    const d = r.distance || {};
    if (r.type === "special") return "Special";
    if (["self", "touch", "sight", "unlimited"].includes(d.type)) {
      const base = titleCase(d.type);
      if (r.type !== "point" && r.type) return `Self (${d.amount ? `${d.amount}-${d.type === "miles" ? "mile" : "foot"} ` : ""}${r.type})`;
      return base;
    }
    const unit = d.type === "miles" ? (d.amount === 1 ? "mile" : "miles") : "feet";
    if (r.type && r.type !== "point") return `Self (${d.amount}-${d.type === "miles" ? "mile" : "foot"} ${r.type})`;
    return d.amount != null ? `${d.amount} ${unit}` : titleCase(d.type || "");
  }
  function spellComponents(s) {
    const c = s.components || {};
    const out = [];
    if (c.v) out.push("V"); if (c.s) out.push("S");
    if (c.m) out.push(`M (${stripTags(typeof c.m === "string" ? c.m : c.m.text || "")})`);
    if (c.r) out.push("R");
    return out.join(", ");
  }
  function spellDuration(s) {
    return (s.duration || []).map((d) => {
      if (d.type === "instant") return "Instantaneous";
      if (d.type === "permanent") return `Until dispelled${d.ends && d.ends.includes("trigger") ? " or triggered" : ""}`;
      if (d.type === "special") return "Special";
      const du = d.duration || {};
      const t = `${du.amount} ${du.type}${du.amount > 1 ? "s" : ""}`;
      return d.concentration ? `Concentration, up to ${t}` : `${du.upTo ? "Up to " : ""}${t}`;
    }).join(" or ");
  }
  const isConc = (s) => (s.duration || []).some((d) => d.concentration);
  const isRitual = (s) => !!(s.meta && s.meta.ritual);

  function itemMeta(i) {
    const bits = [i.typeName];
    if (i.rarity && i.rarity !== "none") bits.push(i.rarity);
    if (i.reqAttune) bits.push(i.reqAttune.toLowerCase());
    if (i.dmg1) bits.push(`${i.dmg1}${i.dmg2 ? `/${i.dmg2}` : ""} ${DMG[i.dmgType] || ""}`.trim());
    if (i.armor || i.shield) bits.push(`AC ${i.shield ? "+" : ""}${i.ac}${i.type === "LA" ? " + Dex" : i.type === "MA" ? " + Dex (max 2)" : ""}`);
    if (i.properties.length) bits.push(i.properties.map((p) => PROPS[p] || p).join(", "));
    if (i.strength) bits.push(`Str ${i.strength}`);
    if (i.stealth) bits.push("Stealth disadvantage");
    return bits.filter(Boolean).join(", ");
  }

  // ------------------------------------------------------------------ trackers, charges, conditions

  // Item charges are a number, or now and then a dice expression such as "{@dice 1d6 + 1}" (use its maximum).
  function chargeCount(v) {
    if (typeof v === "number") return Math.max(0, Math.floor(v));
    const d = parseDice(stripTags(v));
    return d ? d.n * d.faces + d.plus : 0;
  }

  function parseDice(expr) {
    const s = String(expr ?? "").replace(/\s+/g, "");
    let m = s.match(/^(\d*)d(\d+)([+-]\d+)?$/i);
    if (m) return { n: Number(m[1] || 1), faces: Number(m[2]), plus: Number(m[3] || 0) };
    m = s.match(/^\d+$/);
    return m ? { n: 0, faces: 0, plus: Number(s) } : null;
  }

  // Rolls "1d6 + 1" and returns { total, rolls }, or null if it isn't a dice expression.
  function rollDice(expr) {
    const d = parseDice(expr);
    if (!d) return null;
    const rolls = Array.from({ length: d.n }, () => 1 + Math.floor(Math.random() * d.faces));
    return { total: Math.max(0, rolls.reduce((a, b) => a + b, 0) + d.plus), rolls };
  }

  const RECHARGE = { dawn: "at dawn", dusk: "at dusk", midnight: "at midnight", restLong: "on a long rest", restShort: "on a short or long rest", special: "as described" };
  // Recharges the Long rest button applies (a long rest usually spans a dawn).
  const LONG_REST_RECHARGE = ["dawn", "dusk", "midnight", "restLong", "restShort"];

  const TRACKER_RESETS = [["short", "Short or long rest"], ["long", "Long rest"], ["manual", "Never (reset by hand)"]];

  // Short reminders of each condition's effects (2024 rules; the 2014 versions differ only in small ways).
  const CONDITIONS = [
    ["Blinded", "Can't see and automatically fail checks that need sight. Attacks against you have advantage; your attacks have disadvantage."],
    ["Charmed", "Can't attack the charmer or target it with harmful abilities or magic. The charmer has advantage on checks to interact with you socially."],
    ["Deafened", "Can't hear and automatically fail checks that need hearing."],
    ["Frightened", "Disadvantage on ability checks and attacks while the source of fear is in sight. You can't willingly move closer to it."],
    ["Grappled", "Speed 0. Disadvantage on attacks against anyone other than the grappler. The grappler can drag or carry you."],
    ["Incapacitated", "No actions, bonus actions or reactions. Concentration is broken. Can't speak. Disadvantage on Initiative."],
    ["Invisible", "Advantage on Initiative. Attacks against you have disadvantage, and your attacks have advantage, unless the other creature can somehow see you."],
    ["Paralyzed", "Incapacitated, speed 0. Automatically fail Strength and Dexterity saves. Attacks against you have advantage, and hits from within 5 feet are critical hits."],
    ["Petrified", "Turned to stone: incapacitated, speed 0. Attacks against you have advantage. Automatically fail Strength and Dexterity saves. Resistance to all damage, immune to poison."],
    ["Poisoned", "Disadvantage on attack rolls and ability checks."],
    ["Prone", "You can only crawl, or spend half your speed to stand up. Disadvantage on attacks. Attacks against you have advantage within 5 feet, disadvantage from farther away."],
    ["Restrained", "Speed 0. Attacks against you have advantage; your attacks have disadvantage. Disadvantage on Dexterity saves."],
    ["Stunned", "Incapacitated. Automatically fail Strength and Dexterity saves. Attacks against you have advantage."],
    ["Unconscious", "Incapacitated and prone, and you drop whatever you're holding. Speed 0. Automatically fail Strength and Dexterity saves. Attacks against you have advantage, and hits from within 5 feet are critical hits."],
  ];
  // Conditions that make you Incapacitated, which ends concentration.
  const BREAKS_CONCENTRATION = ["Incapacitated", "Paralyzed", "Petrified", "Stunned", "Unconscious"];

  function exhaustionText(level, classic) {
    if (!level) return "";
    if (!classic) return `−${2 * level} to every d20 test (attacks, saves and ability checks) and −${5 * level} ft. speed.${level >= 6 ? " At level 6 you die." : ""} A long rest removes 1 level.`;
    const steps = ["Disadvantage on ability checks", "speed halved", "disadvantage on attacks and saves", "hit point maximum halved", "speed 0", "death"];
    return `${steps.slice(0, level).join("; ")}. A long rest with food and drink removes 1 level.`;
  }

  // 2024 rules cap the concentration DC at 30.
  const concentrationDC = (damage) => Math.min(30, Math.max(10, Math.floor(damage / 2)));

  function sizeName(sz) { return ({ T: "Tiny", S: "Small", M: "Medium", L: "Large", H: "Huge", G: "Gargantuan" })[sz] || sz; }

  return {
    ABILS, ABIL_NAMES, SKILLS, SCHOOLS, DMG, PROPS, newCharacter, applyImport, normalizeItem, normalizeSpell, derive, mod, fmt, uid, titleCase, stripTags,
    spellLevelSchool, spellTime, spellRange, spellComponents, spellDuration, isConc, isRitual, itemMeta, sizeName, totalLevel,
    chargeCount, rollDice, RECHARGE, LONG_REST_RECHARGE, TRACKER_RESETS, CONDITIONS, BREAKS_CONCENTRATION, exhaustionText, concentrationDC,
  };
})();
