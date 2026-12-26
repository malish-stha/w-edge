import { EMOTES, type EmoteId } from "@worlds-edge/shared";
import { icon } from "./icons.ts";

/** How far the mouse must lean toward an emote before it counts, and how far it can go (pixels). */
const DEAD = 26, REACH = 90;
/** Held for less than this, the key was only tapped: the wheel stays up until something is chosen. */
const TAP_MS = 220;

/**
 * Eight emotes in a ring. Hold the key, lean the mouse toward one and let go;
 * or tap the key and choose with a click or the numbers 1 to 8.
 */
export class EmoteWheel {
  private el = document.getElementById("emotes") as HTMLDivElement;
  private title: HTMLElement;
  private hint: HTMLElement;
  private slots: HTMLElement[];
  private lean = { x: 0, y: 0 };
  private chosen = -1;
  private openedAt = 0;
  /** Chosen, or thought better of (null). */
  onClose: (id: EmoteId | null) => void = () => {};
  /** The mouse has moved on to another. */
  onTurn: () => void = () => {};

  constructor() {
    this.el.innerHTML = `<div class="ring">${EMOTES.map((e, i) => {
      const a = (i / EMOTES.length) * Math.PI * 2;
      return `<div class="emote" style="--x:${Math.sin(a).toFixed(4)};--y:${(-Math.cos(a)).toFixed(4)}"><div class="hex"><div class="art">${icon(`emote-${e.id}`)}</div></div><kbd>${i + 1}</kbd></div>`;
    }).join("")}<div class="middle"><strong></strong><span></span></div></div>`;
    this.slots = [...this.el.querySelectorAll<HTMLElement>(".emote")];
    this.title = this.el.querySelector("strong")!;
    this.hint = this.el.querySelector(".middle span")!;
  }

  get isOpen() { return !this.el.hidden; }

  open() {
    this.lean = { x: 0, y: 0 };
    this.openedAt = performance.now();
    this.el.hidden = false;
    this.show(-1);
  }

  /** The key has come back up. */
  release() {
    if (!this.isOpen) return;
    if (this.chosen >= 0) this.choose(this.chosen);
    else if (performance.now() - this.openedAt > TAP_MS) this.close();
  }

  choose(i = this.chosen) { this.close(EMOTES[i]?.id ?? null); }

  close(id: EmoteId | null = null) {
    if (!this.isOpen) return;
    this.el.hidden = true;
    this.onClose(id);
  }

  move(dx: number, dy: number) {
    const v = this.lean;
    v.x += dx; v.y += dy;
    const d = Math.hypot(v.x, v.y);
    if (d > REACH) { v.x *= REACH / d; v.y *= REACH / d; }
    const n = EMOTES.length, i = d < DEAD ? this.chosen : (Math.round((Math.atan2(v.x, -v.y) / (Math.PI * 2)) * n) + n) % n;
    if (i !== this.chosen) { this.show(i); this.onTurn(); }
  }

  /** Greyed out while they couldn't do any of it. */
  allow(can: boolean) {
    if (this.el.classList.contains("barred") === !can) return;
    this.el.classList.toggle("barred", !can);
    this.show(this.chosen);
  }

  private show(i: number) {
    this.chosen = i;
    this.slots.forEach((s, n) => s.classList.toggle("on", n === i));
    const can = !this.el.classList.contains("barred");
    this.title.textContent = EMOTES[i]?.name ?? "Emotes";
    this.hint.textContent = can ? (i < 0 ? "Move the mouse" : "") : "Stand still on the ground first";
  }
}
