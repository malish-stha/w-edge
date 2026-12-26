import {
  GEAR_SLOTS, PLAYER_MAX_HP, QUALITY_NAMES, UNLOCK_LEVELS, colossusItem, gearDef, gearForClass, gearStats, itemStats, tempering, tokenPrice,
  type GearDef, type GearSlot, type GearState, type ItemStats, type OwnedGear,
} from "@worlds-edge/shared";
import { icon } from "./icons.ts";

const SLOT_TITLES: Record<GearSlot, string> = { weapon: "Weapon", armour: "Armour", charm: "Charm" };
/** How each number (or a change in it) reads, and in which order. */
const STATS: Array<[keyof ItemStats, (n: number) => string]> = [
  ["health", (n) => `${signed(n)}% damage`], ["guard", (n) => `${signed(n)}% guard damage`], ["hp", (n) => `${signed(n)} health`],
  ["cut", (n) => `${Math.abs(n)}% ${n > 0 ? "less" : "more"} damage taken`],
];

export const gearIcon = (def: GearDef) => (def.slot === "weapon" ? `weapon-${def.classId}` : def.slot);
const signed = (n: number) => (n > 0 ? `+${n}` : `\u2212${Math.abs(n)}`);

/** "Fine, level 3" (charms have no level). */
export function rank(item: OwnedGear): string {
  return gearDef(item.id)?.slot === "charm" ? "Charm" : `${QUALITY_NAMES[item.quality]}, level ${item.level}`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

export interface GearPanelHost {
  gear(): GearState | null;
  self(): { classId: string; level: number } | undefined;
  /** Standing with the outfitter. */
  atOutfitter(): boolean;
  /** Gear can't be changed inside the dungeon. */
  inDungeon(): boolean;
  send(type: string, payload: unknown): void;
}

/**
 * Everything you own, slot by slot, each piece compared with what you're
 * wearing. At the outfitter's it also tempers gear and trades rim tokens.
 */
export class GearPanel {
  private root = document.getElementById("gear-panel") as HTMLDivElement;
  private body = document.getElementById("gear-body") as HTMLDivElement;
  private purse = document.getElementById("gear-purse") as HTMLDivElement;
  private atShop = false;

  constructor(private host: GearPanelHost) { }

  get isOpen() { return !this.root.hidden; }
  open() { this.root.hidden = false; this.render(); this.body.scrollTop = 0; }
  close() { this.root.hidden = true; }

  /** A piece just came off the anvil: let it glow for a moment. */
  flash(id: string) {
    const row = this.body.querySelector(`[data-item="${id}"]`);
    row?.classList.remove("forged");
    void (row as HTMLElement | null)?.offsetWidth;
    row?.classList.add("forged");
  }

  /** Redraw if you've walked up to or away from the outfitter. */
  tick() { if (this.isOpen && this.host.atOutfitter() !== this.atShop) this.render(); }

  render() {
    const gear = this.host.gear(), self = this.host.self();
    if (!this.isOpen || !self) return;
    // Keep keyboard focus on the same button after a redraw.
    const focused = (document.activeElement as HTMLElement | null)?.dataset.key;
    this.atShop = this.host.atOutfitter();
    if (!gear) {
      this.purse.replaceChildren();
      this.body.replaceChildren(el("p", "muted", "Gear is kept on the game server, so there's none when you fly solo."));
      return;
    }
    const coin = (name: string, n: number, title: string) => {
      const c = el("span", `coin ${name}`);
      c.innerHTML = icon(name);
      c.append(el("b", "", String(n)), document.createTextNode(title));
      return c;
    };
    this.purse.replaceChildren(
      coin("marks", gear.marks, gear.marks === 1 ? "harbour mark" : "harbour marks"),
      coin("tokens", gear.tokens, gear.tokens === 1 ? "rim token" : "rim tokens"),
    );

    const parts: HTMLElement[] = [this.totals(gear)];
    if (this.host.inDungeon()) parts.push(el("p", "muted", "What you wore through the gate is what you fight in. Change it back in the world."));
    for (const slot of GEAR_SLOTS) parts.push(this.section(slot, gear, self));
    parts.push(this.trade(gear, self));
    this.body.replaceChildren(...parts);
    if (focused) this.body.querySelector<HTMLElement>(`[data-key="${focused}"]`)?.focus();
  }

  private totals(gear: GearState) {
    const s = gearStats(gear), dl = el("dl", "totals");
    const pct = (k: number) => { const n = Math.round((k - 1) * 100); return n ? `${signed(n)}%` : "0%"; };
    for (const [name, value, on] of [
      ["Health", String(s.maxHp), s.maxHp > PLAYER_MAX_HP], ["Damage", pct(s.health), s.health > 1],
      ["Guard damage", pct(s.guard), s.guard > 1], ["Damage taken", pct(s.taken), s.taken < 1],
    ] as Array<[string, string, boolean]>) {
      const d = el("div", on ? "on" : "");
      d.append(el("dt", "", name), el("dd", "", value));
      dl.append(d);
    }
    return dl;
  }

  private section(slot: GearSlot, gear: GearState, self: { classId: string; level: number }) {
    const box = el("section");
    const all = gearForClass(self.classId, slot);
    const owned = all.flatMap((def) => { const item = gear.items.find((i) => i.id === def.id); return item ? [{ def, item }] : []; });
    const head = el("h3", "", SLOT_TITLES[slot]);
    head.append(el("small", "", `${owned.length} of ${all.length} found`));
    box.append(head);
    if (!owned.length) {
      box.append(el("p", "muted", slot === "charm" ? "Creatures beyond the first isle carry charms, which change how a move works." : slot === "weapon" ? "The first creature you bring down will have one." : "Creatures all over the isles carry it."));
      return box;
    }
    const worn = owned.find((o) => o.item.id === gear.equipped[slot]);
    const strength = (i: OwnedGear) => { const s = itemStats(i); return s.health + s.guard + s.hp + s.cut; };
    owned.sort((a, b) => Number(b === worn) - Number(a === worn) || strength(b.item) - strength(a.item));
    const list = el("ul", "characters");
    for (const { def, item } of owned) list.append(this.row(def, item, item === worn?.item, worn?.item ?? null, gear, self));
    box.append(list);
    return box;
  }

  private row(def: GearDef, item: OwnedGear, isWorn: boolean, worn: OwnedGear | null, gear: GearState, self: { classId: string; level: number }) {
    const li = el("li", `character gear-row q${item.quality}${isWorn ? " worn" : ""}`);
    li.dataset.item = item.id;
    const art = el("span", "art");
    art.innerHTML = icon(gearIcon(def));
    const who = el("span", "who");
    who.append(el("strong", "", def.name));
    if (def.slot === "charm") who.append(el("small", "", def.blurb));
    else {
      who.append(el("small", "", rank(item)), this.numbers(itemStats(item)));
      if (!isWorn) who.append(this.compare(itemStats(item), worn ? itemStats(worn) : null));
    }
    const buttons = el("span", "buttons");
    const wear = el("button", isWorn ? "secondary" : "primary", isWorn ? "Take off" : "Wear");
    wear.dataset.key = `wear-${item.id}`;
    wear.disabled = this.host.inDungeon();
    wear.onclick = () => this.host.send("gear:equip", { slot: def.slot, id: isWorn ? "" : item.id });
    buttons.append(wear);
    if (this.atShop && self.level >= UNLOCK_LEVELS.services && def.slot !== "charm" && def.source === "wild") {
      const step = tempering(item, self.level);
      if ("cost" in step) {
        const b = el("button", "secondary temper");
        b.dataset.key = `temper-${item.id}`;
        b.innerHTML = `Temper ${icon("marks")}<b>${step.cost}</b>`;
        b.disabled = gear.marks < step.cost;
        const next = itemStats(step.next), now = itemStats(item);
        b.title = `To level ${step.next.level}: ${STATS.filter(([k]) => next[k] !== now[k]).map(([k, say]) => say(next[k] - now[k])).join(", ")}`;
        b.setAttribute("aria-label", `Temper ${def.name} for ${step.cost} marks. ${b.title}`);
        b.onclick = () => this.host.send("gear:temper", { id: item.id });
        buttons.append(b, el("small", "gain", b.title));
      } else buttons.append(el("small", "", step.reason));
    }
    li.append(art, who, buttons);
    return li;
  }

  private numbers(s: ItemStats) {
    return el("span", "numbers", STATS.filter(([k]) => s[k]).map(([k, say]) => say(s[k])).join(", "));
  }

  /** What would change if you put this on. */
  private compare(s: ItemStats, worn: ItemStats | null) {
    const box = el("span", "compare");
    for (const [k, say] of STATS) {
      const d = s[k] - (worn?.[k] ?? 0);
      if (worn && d) box.append(el("i", d > 0 ? "up" : "down", say(d)));
    }
    return box;
  }

  /** The Colossus's own gear: a known price for a known reward. */
  private trade(gear: GearState, self: { classId: string; level: number }) {
    const box = el("section");
    const goods = gearForClass(self.classId).filter((g) => tokenPrice(g) && !gear.items.some((i) => i.id === g.id));
    const open = this.atShop && self.level >= UNLOCK_LEVELS.services;
    const head = el("h3", "", "The outfitter");
    box.append(head, el("p", "muted", open
      ? "Tempers your finds for marks, up to your own level. Trades the Colossus's gear for the rim tokens it drops."
      : self.level < UNLOCK_LEVELS.services
        ? `Works for level ${UNLOCK_LEVELS.services} and up, by the weapon racks in the training yard.`
        : "By the weapon racks in the training yard: tempers finds for marks, and trades these for rim tokens."));
    if (!goods.length) { box.append(el("p", "muted", "You have everything the Colossus carried.")); return box; }
    const list = el("ul", "characters");
    for (const def of goods) {
      const item = colossusItem(def), price = tokenPrice(def);
      const li = el("li", "character gear-row q4 unowned"), art = el("span", "art"), who = el("span", "who"), buttons = el("span", "buttons");
      art.innerHTML = icon(gearIcon(def));
      who.append(el("strong", "", def.name));
      if (def.slot === "charm") who.append(el("small", "", def.blurb));
      else who.append(el("small", "", rank(item)), this.numbers(itemStats(item)));
      const b = el("button", "secondary temper");
      b.dataset.key = `buy-${def.id}`;
      b.innerHTML = `${open ? "Trade " : ""}${icon("tokens")}<b>${price}</b>`;
      b.setAttribute("aria-label", `${def.name}: ${price} rim tokens`);
      b.disabled = !open || gear.tokens < price;
      b.onclick = () => this.host.send("gear:buy", { id: def.id });
      buttons.append(b);
      li.append(art, who, buttons);
      list.append(li);
    }
    box.append(list);
    return box;
  }
}
