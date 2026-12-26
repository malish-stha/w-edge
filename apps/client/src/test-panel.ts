import {
  CLASSES, CLASS_ARTS, CLASS_MECHANICS, COLOSSUS, MANTLES, MANTLE_ARTS, MANTLE_EXPLORE, MANTLE_GREATS, MANTLE_SKILLS, MANTLE_SKILLS_2, MANTLE_SKILLS_3, MANTLE_ULTIMATES,
  pathsForMantle, techniqueDisplay, techniquesForClass,
} from "@worlds-edge/shared";
import type { PlayerView } from "./session.ts";

export interface TestPanelHost {
  self(): PlayerView | undefined;
  inDungeon(): boolean;
  send(type: string, payload: unknown): void;
  close(): void;
}

/** Somewhere to try things: [name, x, y, z]. */
const PLACES: Array<[string, number, number, number]> = [
  ["Training dummies", -66, 3.6, 34],
  ["Monsters", 150, 19.5, -281],
  ["High up, to dive", -66, 60, 10],
  ["Colossus gate", COLOSSUS.gate.x, COLOSSUS.gate.y + 1, COLOSSUS.gate.z + 4],
];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** For test characters: become any class with any mantle on the spot, and see what every key does. */
export class TestPanel {
  private root = document.getElementById("test-panel") as HTMLDivElement;
  private body = document.getElementById("test-body") as HTMLDivElement;
  private drawn = "";
  private tireless = true;
  private spar = false;

  constructor(private host: TestPanelHost) { }

  get isOpen() { return !this.root.hidden; }
  open() { this.root.hidden = false; this.drawn = ""; this.update(); this.body.parentElement!.scrollTop = 0; }
  close() { this.root.hidden = true; }
  /** A new room starts every test character the same way. */
  reset() { this.tireless = true; this.spar = false; }

  /** The server decides what you are; redraw when it changes. */
  update() {
    const p = this.host.self();
    if (!this.isOpen || !p) return;
    const now = [p.classId, p.mantle, p.technique, p.mantlePath, this.tireless, this.spar].join("|");
    if (now === this.drawn) return;
    const focus = (document.activeElement as HTMLElement | null)?.dataset?.pick;
    this.drawn = now;
    const kit = (key: string) => (id: string) => this.host.send("dev:kit", { [key]: id });
    const technique = techniqueDisplay(p.technique, p.classId, p.mantle);
    const path = pathsForMantle(p.mantle).find((m) => m.id === p.mantlePath);
    this.body.replaceChildren(
      this.pick("Class", CLASSES, p.classId, kit("classId")),
      this.pick("Mantle", MANTLES, p.mantle, kit("mantle")),
      this.pick("Technique", techniquesForClass(p.classId).map((t) => ({ id: t.id, name: techniqueDisplay(t.id, p.classId, p.mantle).title })), p.technique, kit("technique")),
      this.pick("Mantle path", pathsForMantle(p.mantle), p.mantlePath, kit("mantlePath")),
      this.pick("Cooldowns", [{ id: "off", name: "Off, ultimate always ready" }, { id: "on", name: "As in the real game" }], this.tireless ? "off" : "on", (id) => {
        this.tireless = id === "off";
        this.host.send("dev:kit", { tireless: this.tireless });
        this.update();
      }),
      this.pick("Practice hits (to try parries and guards)", [{ id: "off", name: "Off" }, { id: "on", name: "One every 3 seconds, after a red ring" }], this.spar ? "on" : "off", (id) => {
        this.spar = id === "on";
        this.host.send("dev:kit", { spar: this.spar });
        this.update();
      }),
      this.moves([
        ["LMB", "Attack", "Click three times for the finisher."],
        [CLASS_MECHANICS[p.classId]?.control ?? "RMB", CLASS_MECHANICS[p.classId]?.name ?? "", CLASS_MECHANICS[p.classId]?.blurb ?? ""],
        ["B", CLASS_ARTS[p.classId]?.name ?? "", CLASS_ARTS[p.classId]?.blurb ?? ""],
        ["", technique.title, techniquesForClass(p.classId).find((t) => t.id === p.technique)?.effect ?? ""],
        ["1", MANTLE_SKILLS[p.mantle]?.name ?? "", MANTLE_SKILLS[p.mantle]?.blurb ?? ""],
        ["2", MANTLE_SKILLS_2[p.mantle]?.name ?? "", MANTLE_SKILLS_2[p.mantle]?.blurb ?? ""],
        ["3", MANTLE_EXPLORE[p.mantle]?.name ?? "", MANTLE_EXPLORE[p.mantle]?.blurb ?? ""],
        ["F", MANTLE_SKILLS_3[p.mantle]?.name ?? "", MANTLE_SKILLS_3[p.mantle]?.blurb ?? ""],
        ["R", MANTLE_GREATS[p.mantle]?.name ?? "", MANTLE_GREATS[p.mantle]?.blurb ?? ""],
        ["Z", MANTLE_ARTS[p.mantle]?.[0].name ?? "", MANTLE_ARTS[p.mantle]?.[0].blurb ?? ""],
        ["X", MANTLE_ARTS[p.mantle]?.[1].name ?? "", MANTLE_ARTS[p.mantle]?.[1].blurb ?? ""],
        ["4", MANTLE_ULTIMATES[p.mantle]?.name ?? "", MANTLE_ULTIMATES[p.mantle]?.blurb ?? ""],
        ["", path?.name ?? "", path?.effect ?? ""],
      ]),
      ...(this.host.inDungeon() ? [] : [this.pick("Go to", PLACES.map(([name], i) => ({ id: String(i), name })), "", (id) => {
        const [, x, y, z] = PLACES[Number(id)];
        this.host.send("dev:teleport", { x, y, z });
        this.host.close();
      })]),
    );
    if (focus) this.body.querySelector<HTMLElement>(`[data-pick="${focus}"]`)?.focus();
  }

  private pick(title: string, options: ReadonlyArray<{ id: string; name: string }>, chosen: string, onPick: (id: string) => void) {
    const set = el("fieldset"), row = el("div", "choices");
    for (const o of options) {
      const b = el("button", "choice", o.name);
      b.type = "button";
      b.dataset.pick = `${title}/${o.id}`;
      if (chosen) b.setAttribute("aria-pressed", String(o.id === chosen));
      b.onclick = () => onPick(o.id);
      row.append(b);
    }
    set.append(el("legend", "", title), row);
    return set;
  }

  private moves(rows: Array<[string, string, string]>) {
    const list = el("ul", "moves");
    for (const [key, name, what] of rows) {
      if (!name) continue;
      const li = el("li"), text = el("span");
      text.append(el("strong", "", name), ` ${what}`);
      li.append(el("kbd", key ? "" : "none", key), text);
      list.append(li);
    }
    return list;
  }
}
