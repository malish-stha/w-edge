import {
  BossPhase, CLASS_ARTS, CLASS_MECHANICS, ENEMY_KINDS, ENEMY_SIZE, EnemyState, LEVEL_XP,
  GREAT, MANTLE_EXPLORE, MANTLE_ARTS, MANTLE_GREATS, MANTLE_SKILLS, MANTLE_SKILLS_2, MANTLE_SKILLS_3, MANTLE_ULTIMATES,
  MAX_LEVEL, Mode, RIM_Z, STAMINA_MAX, UNLOCK_LEVELS, levelProgress, techniqueDisplay, type PingMessage,
} from "@worlds-edge/shared";
import { icon } from "./icons.ts";
import type { Objective } from "./objectives.ts";
import type { BossView, EnemyView, PlayerView, Roster } from "./session.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const MODE_LABELS: Record<number, string> = {
  [Mode.Ground]: "Walking",
  [Mode.Air]: "Airborne",
  [Mode.Flight]: "Flying",
  [Mode.Dive]: "Diving",
};

type Project = (x: number, y: number, z: number) => { x: number; y: number } | null;

interface Popup { el: HTMLDivElement; x: number; y: number; z: number; dx: number; t: number; life: number; big: boolean }
interface Slot { el: HTMLElement; art: HTMLElement; state: HTMLElement; name: HTMLElement; key: HTMLElement; title: string; ready: boolean }

/** Something shown on the compass. */
export interface CompassMark { id: string; icon: string; kind: string; x: number; z: number }

/** Write to the page only when something changed. */
function put(el: HTMLElement, text: string) { if (el.textContent !== text) el.textContent = text; }
function style(el: HTMLElement, name: string, value: string) { if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value); }

/** How much of the horizon the compass shows, in radians. */
const COMPASS_SPAN = 2.4;

export class Hud {
  private root = $("hud");
  private who = $("who");
  private status = $("status");
  private mode = $("mode");
  private speed = $("speed");
  private altitude = $("altitude");
  private flight = $("flight");
  private staminaFill = $("stamina-fill");
  private compass = $("compass");
  private strip = $("compass-strip");
  private compassText = $("compass-text");
  private help = $("help");
  private debug = $("debug");
  private hpFill = $("hp-fill");
  private hpTrail = $("hp-trail");
  private hpText = $("hp-text");
  private level = $("level");
  private xpFill = $("xp-fill");
  private xpText = $("xp-text");
  private objective = $("objective");
  private waypoint = $("waypoint");
  private hitMark = $("hit-marker");
  private lowHealth = $("low-health");
  private card = $("title-card");
  private slots: Slot[] = [];
  private marks = new Map<string, HTMLElement>();
  private ticks: HTMLElement[] = [];
  private trail = 1;
  private bossTrail = 1;
  private objectiveId = "";
  private cards: Array<{ title: string; line: string; kind: string }> = [];
  private cardShowing = false;
  /** Player setting: show floating damage. */
  damageNumbers = true;
  private prompt = $("prompt");
  private downed = $("downed");
  private vignette = $("vignette");
  private notices = $("notices");
  private labelLayer = $("labels");
  private labels = new Map<string, HTMLDivElement>();
  private enemyBars = new Map<string, HTMLDivElement>();
  private popups: Popup[] = [];
  private lockReticle = $("lock-reticle");
  private pingTags: Array<{ el: HTMLDivElement; ping: PingMessage; t: number; life: number }> = [];
  private rallyTag: HTMLDivElement | null = null;

  constructor() {
    // The class skill, the mantle's own, its two forbidden arts and the weapon's (the stylesheet puts the ultimate at the end).
    const bar = $("hotbar");
    for (const [id, key] of [["class", "RMB"], ["one", "1"], ["two", "2"], ["three", "3"], ["five", "F"], ["great", "R"], ["ult", "4"], ["forbidden", "Z"], ["forbidden", "X"], ["forbidden own", "B"]]) {
      const el = document.createElement("div");
      el.className = `slot ${id}`;
      el.innerHTML = `<div class="hex"><div class="art"></div><div class="sweep"></div><b></b></div><kbd>${key}</kbd><span></span>`;
      bar.append(el);
      this.slots.push({ el, art: el.querySelector(".art")!, state: el.querySelector("b")!, name: el.querySelector("span")!, key: el.querySelector("kbd")!, title: "", ready: true });
    }
    // Ticks every fifteen degrees around the compass.
    for (let i = 0; i < 24; i++) {
      const tick = document.createElement("i");
      if (i % 3 === 0) tick.className = "major";
      this.strip.append(tick);
      this.ticks.push(tick);
    }
  }

  show(title: string) {
    this.who.textContent = title;
    this.root.hidden = false;
  }

  hide() {
    this.root.hidden = true;
    for (const el of this.labels.values()) el.remove();
    for (const el of this.enemyBars.values()) el.remove();
    for (const p of this.popups) p.el.remove();
    for (const p of this.pingTags) p.el.remove();
    this.rallyTag?.remove(); this.rallyTag = null;
    this.lockReticle.hidden = true;
    this.labels.clear();
    this.enemyBars.clear();
    this.popups = [];
    this.pingTags = [];
    this.notices.replaceChildren();
    $("finds").replaceChildren();
    this.clearCards();
    this.objectiveId = "";
    this.waypoint.hidden = true;
  }

  /** Show or hide the controls panel; the choice is remembered for next time. */
  toggleHelp() {
    this.help.hidden = !this.help.hidden;
    try { localStorage.setItem("we.help", this.help.hidden ? "hidden" : "shown"); } catch { /* private mode */ }
  }

  /** The controls list starts folded away; show it to anyone who left it open. */
  restoreHelp() {
    try { this.help.hidden = localStorage.getItem("we.help") !== "shown"; } catch { /* private mode */ }
  }
  toggleDebug() { this.debug.hidden = !this.debug.hidden; }
  get debugVisible() { return !this.debug.hidden; }

  setStatus(text: string) {
    if (this.status.textContent !== text) this.status.textContent = text;
  }

  setDebug(text: string) { this.debug.textContent = text; }

  update(self: PlayerView, online: boolean, dt: number) {
    const hSpeed = Math.hypot(self.vx, self.vz);
    const speed = Math.hypot(self.vx, self.vy, self.vz);
    let label = MODE_LABELS[self.mode] ?? "";
    if (self.mode === Mode.Flight && hSpeed < 2 && Math.abs(self.vy) < 2) label = "Hovering";
    if (self.mode === Mode.Flight && hSpeed > 20) label = "Boosting";
    if (self.teleportCooldown >= 0.05) label += `, blink in ${self.teleportCooldown.toFixed(1)}`;
    put(this.mode, label);
    // Speed and height matter in the air; on foot they'd only be clutter.
    this.flight.classList.toggle("on", self.mode !== Mode.Ground);
    put(this.speed, String(Math.round(speed)));
    put(this.altitude, String(Math.round(self.y)));
    style(this.staminaFill, "width", `${((self.stamina / STAMINA_MAX) * 100).toFixed(1)}%`);
    this.staminaFill.classList.toggle("exhausted", self.exhausted === 1);
    this.staminaFill.parentElement!.classList.toggle("full", self.stamina >= STAMINA_MAX - 0.5);

    const hp = self.maxHp ? self.hp / self.maxHp : 1;
    // What you just lost stays lit for a moment, then drains.
    this.trail = hp > this.trail ? hp : Math.max(hp, this.trail - dt * (0.12 + (this.trail - hp) * 1.6));
    style(this.hpFill, "width", `${(hp * 100).toFixed(1)}%`);
    style(this.hpTrail, "width", `${(this.trail * 100).toFixed(1)}%`);
    const low = hp < 0.3;
    this.hpFill.parentElement!.classList.toggle("low", low);
    this.lowHealth.classList.toggle("on", low && self.downTime <= 0);
    put(this.hpText, `${Math.ceil(self.hp)} / ${self.maxHp}`);
    put(this.level, String(self.level));
    style(this.xpFill, "width", `${(levelProgress(self.xp) * 100).toFixed(1)}%`);
    put(this.xpText, self.level >= MAX_LEVEL ? "Highest level" : `${self.xp} / ${LEVEL_XP[self.level]} XP`);
    this.downed.hidden = self.downTime <= 0;

    const locked = !self.mantleAwakened;
    const skill = (i: number, title: string, cd: number, max: number) => this.slot(i, title, !online || locked ? -1 : cd, max, "");
    const s1 = MANTLE_SKILLS[self.mantle], s2 = MANTLE_SKILLS_2[self.mantle], s3 = MANTLE_EXPLORE[self.mantle];
    skill(1, s1?.name ?? "Mantle 1", self.abilityCooldown, s1?.cooldown ?? 8);
    const tooLow = online && !locked && self.level < UNLOCK_LEVELS.secondSkill;
    this.slot(2, s2?.name ?? "Mantle 2", !online || locked || tooLow ? -1 : self.ability2Cooldown, s2?.cooldown ?? 7, tooLow ? `Lv ${UNLOCK_LEVELS.secondSkill}` : "");
    skill(3, s3?.name ?? "Explore", self.exploreCooldown, s3?.cooldown ?? 6);
    const s5 = MANTLE_SKILLS_3[self.mantle], great = MANTLE_GREATS[self.mantle];
    const later = (i: number, title: string, cd: number, max: number, level: number, word = "") => {
      const low = online && !locked && self.level < level;
      this.slot(i, title, !online || locked || low ? -1 : cd, max, low ? `Lv ${level}` : word);
    };
    later(4, s5?.name ?? "Mantle 3", self.ability5Cooldown, s5?.cooldown ?? 9, UNLOCK_LEVELS.thirdSkill);
    const held = this.gatheredAt ? Math.min(1, (performance.now() - this.gatheredAt) / 1000 / GREAT.gather) : 0;
    later(5, great?.name ?? "Great power", self.greatCooldown, great?.cooldown ?? 16, UNLOCK_LEVELS.great, held ? (held < 1 ? `${Math.floor(held * 100)}%` : "Full") : "");
    this.slots[5].el.classList.toggle("charged", held >= 1);
    this.slots[5].el.classList.toggle("held", held > 0);
    const arts = MANTLE_ARTS[self.mantle];
    later(7, arts?.[0].name ?? "Forbidden art", self.art1Cooldown, arts?.[0].cooldown ?? 26, UNLOCK_LEVELS.arts);
    later(8, arts?.[1].name ?? "Forbidden art", self.art2Cooldown, arts?.[1].cooldown ?? 28, UNLOCK_LEVELS.arts);
    // The weapon's art needs no mantle.
    const own = CLASS_ARTS[self.classId], early = online && self.level < UNLOCK_LEVELS.classArt;
    this.slot(9, own?.name ?? "Class art", !online || early ? -1 : self.art3Cooldown, own?.cooldown ?? 22, early ? `Lv ${UNLOCK_LEVELS.classArt}` : "");
    const charged = self.ultCharge >= 100;
    this.slot(6, MANTLE_ULTIMATES[self.mantle]?.name ?? "Ultimate", !online || locked ? -1 : charged ? 0 : 100 - self.ultCharge, 100, charged ? "" : `${Math.floor(self.ultCharge)}%`);
    this.slots[6].el.classList.toggle("charged", !locked && charged);

    // Class skill and the technique that shapes it.
    const mech = CLASS_MECHANICS[self.classId];
    const stance = self.guarding ? (self.classId === "saber" ? "Parry" : "Guard") : self.classCharge > 0 ? `×${self.classCharge}` : "";
    this.slot(0, mech?.name ?? "Class skill", !online ? -1 : self.classCooldown, 2, stance);
    this.slots[0].el.classList.toggle("charged", self.classCharge > 0);
    put(this.slots[0].key, mech?.control === "RMB" ? "RMB" : "Dive");
    this.slots[0].el.title = techniqueDisplay(self.technique, self.classId, self.mantle).title;
  }

  /** When you began gathering your great power, or 0. */
  private gatheredAt = 0;
  gathering(on: boolean) { this.gatheredAt = on ? performance.now() : 0; }

  /** One hexagon: `cd` seconds left of `max` (-1 = locked), and a word that replaces the countdown. */
  private slot(i: number, title: string, cd: number, max: number, word: string) {
    const s = this.slots[i];
    if (s.title !== title) { s.title = title; s.art.innerHTML = icon(title); s.name.textContent = title; }
    const locked = cd < 0, waiting = cd >= 0.05;
    s.el.classList.toggle("locked", locked);
    s.el.classList.toggle("waiting", waiting);
    style(s.el, "--left", locked ? "0" : (Math.min(1, cd / max) * 100).toFixed(1));
    put(s.state, word || locked ? word : (waiting ? (cd >= 1 ? String(Math.ceil(cd)) : cd.toFixed(1)) : ""));
    // A flash the moment it comes back.
    if (!waiting && !locked && !s.ready) { s.el.classList.remove("back"); void s.el.offsetWidth; s.el.classList.add("back"); }
    s.ready = !waiting;
  }

  /** The strip of horizon at the top: ticks, and marks for the places and people that matter. */
  updateCompass(self: PlayerView, yaw: number, marks: CompassMark[]) {
    const wrap = (a: number) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
    const place = (el: HTMLElement, bearing: number, stick: boolean) => {
      let k = wrap(bearing - yaw) / COMPASS_SPAN;
      const inside = Math.abs(k) < 0.5;
      if (!inside && !stick) { if (el.style.display !== "none") el.style.display = "none"; return; }
      k = Math.max(-0.5, Math.min(0.5, k));
      el.style.display = "";
      el.style.left = `${((k + 0.5) * 100).toFixed(2)}%`;
      el.style.opacity = inside ? String(Math.min(1, (0.5 - Math.abs(k)) * 7 + (stick ? 0.55 : 0))) : "0.55";
    };
    for (const [i, tick] of this.ticks.entries()) place(tick, (i / 24) * Math.PI * 2, false);
    const seen = new Set<string>();
    for (const m of marks) {
      seen.add(m.id);
      let el = this.marks.get(m.id);
      if (!el) {
        el = document.createElement("span");
        el.className = `mark ${m.kind}`;
        el.innerHTML = icon(m.icon);
        this.strip.append(el);
        this.marks.set(m.id, el);
      }
      place(el, Math.atan2(m.x - self.x, m.z - self.z), m.kind === "goal");
    }
    for (const [id, el] of this.marks) if (!seen.has(id)) { el.remove(); this.marks.delete(id); }
    const toRim = self.z - RIM_Z;
    put(this.compassText, toRim > 0 ? `${toRim >= 1000 ? `${(toRim / 1000).toFixed(1)} km` : `${Math.round(toRim)} m`} to the World's Edge` : "Beyond the World's Edge");
  }

  /** The current goal: words on the right, and a marker in the world pointing to it. */
  updateObjective(o: Objective | null, self: PlayerView, project: Project) {
    this.objective.hidden = !o;
    if (!o) { this.waypoint.hidden = true; return; }
    if (this.objectiveId !== o.id) {
      put($("objective-title"), o.title);
      put($("objective-tip"), o.tip);
      this.objective.classList.remove("new");
      void this.objective.offsetWidth;
      this.objective.classList.add("new");
      this.objectiveId = o.id;
    }
    put($("objective-text"), o.text);
    const d = Math.hypot(o.at.x - self.x, o.at.y - self.y, o.at.z - self.z);
    const s = project(o.at.x, o.at.y, o.at.z);
    const w = window.innerWidth, h = window.innerHeight;
    this.waypoint.hidden = d < 9 || !s;
    if (!s || d < 9) return;
    this.waypoint.style.left = `${Math.max(40, Math.min(w - 40, s.x)).toFixed(1)}px`;
    this.waypoint.style.top = `${Math.max(110, Math.min(h - 190, s.y)).toFixed(1)}px`;
    // Steps aside when it would sit on the crosshair.
    style(this.waypoint, "opacity", Math.hypot(s.x - w / 2, s.y - h / 2) < 70 ? "0.35" : "1");
    put(this.waypoint.querySelector("span")!, d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d)} m`);
  }

  /** A name across the sky: places as you reach them, levels as you gain them. */
  titleCard(title: string, line: string, kind = "") {
    // A place name is only true while you're there: anything newer replaces it.
    this.cards = this.cards.filter((c) => c.kind);
    this.cards.push({ title, line, kind });
    if (!this.cardShowing || !this.cardKind) this.nextCard();
  }
  private cardKind = "";

  /** Drop cards about a place you've just left. */
  clearCards() {
    this.cards = [];
    this.card.replaceChildren();
    this.cardShowing = false;
  }

  private nextCard() {
    const c = this.cards.shift();
    this.cardShowing = !!c;
    this.cardKind = c?.kind ?? "";
    if (!c) return;
    const el = document.createElement("div");
    el.className = c.kind;
    const strong = document.createElement("strong"), small = document.createElement("span");
    strong.textContent = c.title;
    small.textContent = c.line;
    el.append(strong, small);
    this.card.replaceChildren(el);
    setTimeout(() => { if (el.isConnected) { el.remove(); this.nextCard(); } }, 4300);
  }

  /** An ultimate's name slashed across the screen as it winds up. */
  cutIn(name: string, hex: string) {
    const el = document.createElement("div"), band = document.createElement("div"), word = document.createElement("strong");
    word.textContent = name;
    band.append(word);
    el.append(band);
    el.style.setProperty("--tint", hex);
    $("cut-in").replaceChildren(el);
    setTimeout(() => el.remove(), 950);
  }

  /** The crosshair confirms a blow you landed. */
  hitMarker(heavy: boolean) {
    this.hitMark.className = "";
    void this.hitMark.offsetWidth;
    this.hitMark.className = heavy ? "on heavy" : "on";
  }

  /** The context prompt near the middle of the screen (key + text), or null to hide it. */
  setPrompt(prompt: { key?: string; text: string } | null) {
    this.prompt.hidden = !prompt;
    if (!prompt) return;
    const html = `${prompt.key ? `<kbd>${prompt.key}</kbd>` : ""}${escapeHtml(prompt.text)}`;
    if (this.prompt.innerHTML !== html) this.prompt.innerHTML = html;
  }

  /** Teammates' frames: name, level, health, and revive progress when down. */
  updateParty(roster: Roster | null, players: PlayerView[], selfId: string) {
    const frames = $("party-frames");
    if (!roster) { if (frames.childElementCount) frames.replaceChildren(); return; }
    const rows = roster.members.filter((m) => m.sessionId !== selfId).map((m) => {
      const p = players.find((x) => x.id === m.sessionId);
      const down = !!p && p.downTime > 0;
      const hp = p ? p.hp / (p.maxHp || 1) : 0;
      return `<div class="party-frame${down ? " down" : ""}">
        <div class="row1"><span class="${m.leader ? "leader" : ""}">${escapeHtml(m.name)}</span><span>${p ? (down ? "down" : `Lv ${p.level}`) : "elsewhere"}</span></div>
        ${p ? `<div class="bar hp${hp < 0.3 ? " low" : ""}"><div style="width:${hp * 100}%"></div></div>` : ""}
        ${down && p!.reviveProgress > 0 ? `<div class="bar revive"><div style="width:${p!.reviveProgress * 100}%"></div></div>` : ""}
      </div>`;
    }).join("");
    if (frames.innerHTML !== rows) frames.innerHTML = rows;
  }

  updateBoss(boss: BossView | null, dt: number) {
    const el = $("boss");
    el.hidden = !boss;
    this.compass.hidden = !!boss;
    if (!boss) return;
    const hp = boss.hp / (boss.maxHp || 1);
    this.bossTrail = hp > this.bossTrail ? hp : Math.max(hp, this.bossTrail - dt * (0.03 + (this.bossTrail - hp) * 1.2));
    $("boss-hp").style.width = `${hp * 100}%`;
    $("boss-hp-trail").style.width = `${this.bossTrail * 100}%`;
    const armoured = boss.phase === BossPhase.Heart && boss.exposed <= 0;
    $("boss-armour").parentElement!.style.visibility = armoured ? "visible" : "hidden";
    $("boss-armour").style.width = `${(boss.armour / (boss.maxArmour || 1)) * 100}%`;
    const objective = boss.phase === BossPhase.Heart && boss.exposed > 0 ? `${boss.objective} (${Math.ceil(boss.exposed)} s)` : boss.objective;
    if ($("boss-objective").textContent !== objective) $("boss-objective").textContent = objective;
  }

  notice(text: string, kind: "" | "level" = "") {
    const el = document.createElement("div");
    el.className = `notice ${kind}`;
    el.textContent = text;
    this.notices.prepend(el);
    while (this.notices.children.length > 3) this.notices.lastElementChild!.remove();
    setTimeout(() => el.remove(), kind === "level" ? 5000 : 4000);
  }

  /** What you just found, set out on the right until you've had time to read it. */
  found(o: { icon: string; quality: number; title: string; line: string; hint: string }) {
    const card = document.createElement("div");
    card.className = `find q${o.quality}`;
    card.innerHTML = `<span class="art">${icon(o.icon)}</span><span class="who"><strong></strong><small></small><em></em></span>`;
    card.querySelector("strong")!.textContent = o.title;
    card.querySelector("small")!.textContent = o.line;
    card.querySelector("em")!.textContent = o.hint;
    const box = $("finds");
    box.append(card);
    while (box.children.length > 3) box.firstElementChild!.remove();
    setTimeout(() => card.classList.add("gone"), 6500);
    setTimeout(() => card.remove(), 7000);
  }

  hurtFlash() {
    this.vignette.classList.add("on");
    requestAnimationFrame(() => requestAnimationFrame(() => this.vignette.classList.remove("on")));
  }

  /** A floating number or word that leaps from a point in the world, then rises and fades. */
  popup(x: number, y: number, z: number, text: string, cls = "") {
    if (!text || (!this.damageNumbers && (cls === "" || cls === "blocked" || cls === "weak"))) return;
    if (this.popups.length > 40) this.popups.shift()!.el.remove();
    const el = document.createElement("div");
    el.className = `popup ${cls}`;
    el.textContent = text;
    this.labelLayer.appendChild(el);
    // Fan out to alternate sides, so quick hits never stack into one smudge.
    this.side = -this.side;
    const word = cls === "xp" || cls === "marks" || cls === "broke";
    this.popups.push({ el, x, y: y + (cls === "broke" ? 0.9 : cls === "xp" ? 0.5 : cls === "marks" ? 0.1 : 0), z, dx: word ? 0 : this.side * (26 + Math.random() * 34), t: 0, life: word || cls === "weak" ? 1.25 : 0.85, big: cls === "weak" || cls === "broke" });
  }
  private side = 1;

  updatePopups(dt: number, project: Project) {
    this.popups = this.popups.filter((p) => {
      p.t += dt;
      if (p.t >= p.life) { p.el.remove(); return false; }
      const s = project(p.x, p.y, p.z);
      if (!s) { p.el.style.display = "none"; return true; }
      const k = p.t / p.life, out = 1 - (1 - k) ** 3;
      const pop = 1 + (p.big ? 0.9 : 0.55) * Math.max(0, 1 - p.t / 0.13);
      p.el.style.display = "";
      p.el.style.transform = `translate(${(s.x + p.dx * out).toFixed(1)}px, ${(s.y - 52 * out).toFixed(1)}px) translate(-50%, -100%) scale(${pop.toFixed(3)})`;
      p.el.style.opacity = String(Math.min(1, (1 - k) * 3));
      return true;
    });
  }

  /** Health and guard bars over nearby enemies that are hurt, staggered, fighting, or marked. */
  updateEnemyBars(enemies: EnemyView[], camX: number, camY: number, camZ: number, project: Project, markedId: string | null = null) {
    const candidates: { e: EnemyView; sx: number; sy: number; marked: boolean }[] = [];
    for (const e of enemies) {
      const marked = e.id === markedId;
      const near = Math.hypot(e.x - camX, e.y - camY, e.z - camZ) < (marked ? 90 : 45);
      const engaged = marked || e.hp < e.maxHp || e.guard < e.maxGuard || (e.state !== EnemyState.Idle && e.kind !== "dummy");
      if (!near || !engaged || e.state === EnemyState.Dead) continue;
      const s = project(e.x, e.y + ENEMY_SIZE[e.kind].height + 0.6, e.z);
      if (!s) continue;
      candidates.push({ e, sx: s.x, sy: s.y, marked });
    }
    // Sort bottom-to-top deterministically so nearby bars stack upward cleanly without jitter.
    candidates.sort((a, b) => (b.sy - a.sy) || a.e.id.localeCompare(b.e.id));
    const placed: { x: number; y: number }[] = [];
    const seen = new Set<string>();
    for (const { e, sx, sy, marked } of candidates) {
      let y = sy;
      for (const p of placed) {
        if (Math.abs(sx - p.x) < 90 && Math.abs(y - p.y) < 27) y = Math.min(y, p.y - 27);
      }
      placed.push({ x: sx, y });
      seen.add(e.id);
      let el = this.enemyBars.get(e.id);
      if (!el) {
        el = document.createElement("div");
        el.className = "enemy-bar";
        el.innerHTML = `<small></small><div class="bar ehp"><div></div></div><div class="bar eguard"><div></div></div>`;
        this.labelLayer.appendChild(el);
        this.enemyBars.set(e.id, el);
      }
      const staggered = e.state === EnemyState.Stagger;
      const exposed = e.state === EnemyState.Exposed;
      el.classList.toggle("marked", marked);
      el.querySelector("small")!.textContent = `${marked ? "★ " : ""}${ENEMY_KINDS[e.kind]?.name ?? e.kind}${staggered ? " · staggered" : exposed ? " · back exposed" : ""}`;
      (el.querySelector(".ehp > div") as HTMLDivElement).style.width = `${(e.hp / e.maxHp) * 100}%`;
      (el.querySelector(".eguard > div") as HTMLDivElement).style.width = `${(staggered ? 1 : e.guard / e.maxGuard) * 100}%`;
      el.classList.toggle("staggered", staggered);
      el.style.left = `${sx}px`;
      el.style.top = `${y}px`;
    }
    for (const [id, el] of this.enemyBars) if (!seen.has(id)) { el.remove(); this.enemyBars.delete(id); }
  }

  updateLock(target: EnemyView | null, project: Project) {
    if (!target || target.state === EnemyState.Dead) { this.lockReticle.hidden = true; return; }
    const s = project(target.x, target.y + (ENEMY_SIZE[target.kind]?.height ?? 1.5) * 0.5, target.z);
    if (!s) { this.lockReticle.hidden = true; return; }
    this.lockReticle.hidden = false;
    this.lockReticle.style.left = `${s.x}px`;
    this.lockReticle.style.top = `${s.y}px`;
  }

  addPing(ping: PingMessage) {
    const label: Record<PingMessage["kind"], string> = {
      ping: `◆ ${ping.from}`,
      weak: `◆ WEAK POINT (${ping.from})`,
      revive: `✚ REVIVE (${ping.from})`,
      target: `★ FOCUS (${ping.from})`,
      rally: `⚑ RALLY (${ping.from})`,
    };
    const el = document.createElement("div");
    el.className = `ping-tag ${ping.kind}`;
    el.textContent = label[ping.kind] ?? ping.from;
    this.labelLayer.appendChild(el);
    this.pingTags.push({ el, ping, t: 0, life: 4.0 });
  }

  updatePings(dt: number, rally: { x: number; y: number; z: number } | null, self: PlayerView | undefined, project: Project) {
    this.pingTags = this.pingTags.filter((item) => {
      item.t += dt;
      if (item.t >= item.life) { item.el.remove(); return false; }
      const s = project(item.ping.x, item.ping.y + 1.8, item.ping.z);
      if (!s) { item.el.style.display = "none"; return true; }
      item.el.style.display = "";
      item.el.style.left = `${s.x}px`;
      item.el.style.top = `${s.y}px`;
      item.el.style.opacity = String(1 - Math.max(0, item.t - 3.0));
      return true;
    });
    if (!rally) {
      this.rallyTag?.remove(); this.rallyTag = null;
      return;
    }
    const s = project(rally.x, rally.y + 3.0, rally.z);
    if (!s) { if (this.rallyTag) this.rallyTag.style.display = "none"; return; }
    if (!this.rallyTag) {
      this.rallyTag = document.createElement("div");
      this.rallyTag.className = "ping-tag rally";
      this.labelLayer.appendChild(this.rallyTag);
    }
    const dist = self ? ` (${Math.round(Math.hypot(rally.x - self.x, rally.z - self.z))} m)` : "";
    this.rallyTag.textContent = `⚑ RALLY${dist}`;
    this.rallyTag.style.display = "";
    this.rallyTag.style.left = `${s.x}px`;
    this.rallyTag.style.top = `${s.y}px`;
  }

  /** Name tags above other players. */
  updateLabels(players: PlayerView[], project: Project) {
    const seen = new Set<string>();
    for (const p of players) {
      if (p.isSelf) continue;
      seen.add(p.id);
      let el = this.labels.get(p.id);
      if (!el) {
        el = document.createElement("div");
        el.className = "label";
        this.labelLayer.appendChild(el);
        this.labels.set(p.id, el);
      }
      const text = p.away ? `${p.name} (reconnecting)` : p.downTime > 0 ? `${p.name} (down)` : `${p.name}  ${p.level}`;
      if (el.textContent !== text) el.textContent = text;
      el.classList.toggle("away", p.away);
      style(el, "--outfit", p.outfit);
      const s = project(p.x, p.y + 2.5 - (p.emote === "sit" ? 0.95 : 0), p.z);
      if (s) {
        el.style.display = "";
        el.style.left = `${s.x}px`;
        el.style.top = `${s.y}px`;
      } else {
        el.style.display = "none";
      }
    }
    for (const [id, el] of this.labels) {
      if (!seen.has(id)) { el.remove(); this.labels.delete(id); }
    }
  }
}
