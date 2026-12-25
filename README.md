# 5e-tools-sheet-creator

A D&D 5e character sheet you fill in by pasting links from [5e.tools](https://5e.tools). It pulls in the rules text and works out your modifiers, AC, HP, attacks and spell slots.

**Use it here: https://davidoo379.github.io/5e-tools-sheet-creator/**

Nothing to install and no account needed. Your characters are saved in your own browser.

## How to use it

1. Click **New character**.
2. On 5e.tools, open the thing you want (a class, species, background, feat, spell, item or creature) and copy the link from the address bar, e.g. `https://5e.tools/spells.html#fireball_xphb`.
3. Paste it into **Add from 5e.tools** and press Enter. You can paste many links at once, one per line, or drag links onto the page.
4. Inside any feature or spell text, **Alt-click** a linked spell, feat, item or creature to add it straight to your sheet.

| 5e.tools page | What it does on the sheet |
| --- | --- |
| `classes.html` | Adds the class with every class feature (shown up to your level), saving throws, proficiencies, hit dice and spellcasting. If you chose a subclass on 5e.tools before copying the link, it's added too. You can also pick one in the Features tab. |
| `races.html` | Sets your species: traits, speed, size, darkvision, fixed skills and languages. Subraces work too. |
| `backgrounds.html` | Sets your background and its fixed proficiencies, and adds its feat automatically (e.g. Magic Initiate for the 2024 Acolyte). |
| `feats.html` | Adds a feat. Alert, Tough, Defense and fixed ability increases are applied to your numbers. |
| `spells.html` | Adds a spell, with a prepared checkbox and full description. |
| `items.html` | Adds an item. Magic variants like `+1 Longsword` work. Equipping armor, shields and weapons updates AC and attacks. |
| `optionalfeatures.html`, `rewards.html`, `charcreationoptions.html` | Adds the entry under Other features (e.g. Eldritch Invocations, Maneuvers, Epic Boons). |
| `bestiary.html` | Adds a companion with its full stat block (familiars, mounts, Wild Shape forms). |

### Adding spells

In the **Spells** tab, **Browse and add spells** opens your class's full spell list. Filter by level or name, click a spell to read it, and click **Add** to put it on your sheet (or **✓ Added** to take it off). It knows which list each of your classes uses, including Eldritch Knight and Arcane Trickster (Wizard list) and subclass spells such as Light Domain. Other classes' lists and every spell are there too, for feats like Magic Initiate.

**My own list:** if a class list won't load, or you want a hand-picked list, paste 5e.tools links to the spells your character can choose from into the spell browser. They're saved with the character, so the list works even when the data servers can't be reached. A link pasted while offline is kept, and its details download later. You can also save any filtered class list to your own list with **Save shown spells to my own list**.

Each spellcasting class also gets links to the matching filtered list on 5e.tools, e.g. [level 1 Sorcerer spells](https://5e.tools/spells.html#blankhash,flstlevel:1=1,flstclass:sorcerer=1).

Anything that needs a choice, such as "choose 2 skills" or "+2/+1 to three abilities", is listed under **Choices to make**. Make the choice on the sheet, then mark the reminder done.

### What it works out for you

- Ability modifiers, proficiency bonus, saving throws, skills with proficiency and expertise, and passive scores
- Armor class from equipped armor, shield, magic bonuses and Unarmored Defense
- Hit point maximum from class hit dice and Constitution (plus Dwarven Toughness and Tough), with damage, healing, temporary HP, death saves and short or long rests
- Weapon attacks: to-hit and damage using Strength, Dexterity or finesse, proficiency, and magic bonuses
- Spell save DC, spell attack, cantrips and prepared counts, and spell slots, including multiclassing and Pact Magic
- Carrying weight, coins and attunement

### Tracking things at the table

- **Trackers:** click **Add tracker** for anything with limited uses, such as Rage, Focus Points, Channel Divinity or Lucky. Give it a maximum and pick when it comes back: on a short or long rest, on a long rest, or only by hand. The rest buttons refill it.
- **Item charges:** magic items with charges (a Wand of Magic Missiles, a Staff of Power) get a charge counter in the inventory and under Trackers. The Long rest button recharges them and rolls the dice for you (e.g. 1d6 + 1 at dawn). You can set charges by hand in an item's details.
- **Concentration:** pick the spell you're concentrating on, or press **Concentrate on this** on a spell. Taking damage reminds you of the Constitution save and its DC. Dropping to 0 hit points or becoming incapacitated ends it.
- **Conditions:** click a condition to turn it on and see a short reminder of what it does, with a link to the full rules. Exhaustion has its own level, and a long rest lowers it by one.

The sheet follows your device's light or dark mode. The theme button in the top bar switches between Auto, Light and Dark.

Anything can be adjusted by hand. Every number has a bonus or override field.

## Keeping your characters safe

On the website, characters are stored **in your browser only**. They don't sync between devices, and clearing your browser's site data deletes them. Use **Export** in the top bar to download a backup file, and **Import file** to load it again, on any device.

## Running it on your own computer (optional)

If you'd rather keep characters as files on your computer, or share one set of characters with your other devices, run the included server. It needs Python 3, which comes with macOS.

```sh
git clone https://github.com/Davidoo379/5e-tools-sheet-creator.git
cd 5e-tools-sheet-creator
python3 server.py
```

Then open <http://localhost:5050>. Characters are saved in the `characters/` folder. On a Mac you can double-click `start.command` instead. If [Tailscale](https://tailscale.com) is running, it also serves the sheet on your Tailscale address and prints the link to open on your other devices.

Options: `PORT=8080` changes the port. `HOST=127.0.0.1,100.x.y.z` picks which addresses to listen on. The default is this computer only.

## How it works

It's plain HTML, CSS and JavaScript, with no build step and no dependencies.

5e.tools blocks automated requests, so the sheet doesn't load 5e.tools pages. It reads the page and `#name_source` part of your link, then looks up the entry in the open-source 5etools data ([5etools-mirror-3/5etools-src](https://github.com/5etools-mirror-3/5etools-src)). It loads that data through the jsDelivr CDN and falls back to GitHub directly if the CDN is unavailable. Downloaded data is cached in your browser for a week.

| File | What it does |
| --- | --- |
| `index.html`, `style.css` | Page and styling |
| `app.js` | The sheet UI: rendering, editing, importing |
| `data.js` | Turns 5e.tools links into data |
| `rules.js` | The 5e rules: modifiers, AC, HP, attacks, spell slots, pending choices |
| `render.js` | Renders 5etools-formatted rules text |
| `spellbook.js` | The Browse and add spells window |
| `store.js` | Saves characters in the browser, or through `server.py` when it's running |
| `server.py` | Optional local server that stores characters as files |

## Notes

This is an unofficial fan project, not affiliated with 5e.tools or Wizards of the Coast. Rules text is loaded from the 5etools data at the moment you add something, and none of it is stored in this repository.
