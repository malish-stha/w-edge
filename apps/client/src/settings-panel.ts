import { DEFAULTS, saveSettings, type Quality, type Settings } from "./settings.ts";
import type { TimeSetting } from "./render/daylight.ts";
import type { ImpactStyle } from "./render/impact.ts";

type Numeric = "master" | "music" | "effects" | "ambience" | "sensitivity" | "fov" | "shake";

const QUALITY: Array<[Quality, string]> = [["low", "Low"], ["medium", "Medium"], ["high", "High"]];
const IMPACTS: Array<[ImpactStyle, string]> = [["full", "Full"], ["soft", "No flashes"], ["off", "Off"]];
const TIMES: Array<[TimeSetting, string]> = [["live", "Passing"], ["morning", "Morning"], ["noon", "Noon"], ["golden", "Sunset"], ["night", "Night"]];

/** The settings screen. Everything applies as you change it, except detail, which needs a reload. */
export class SettingsPanel {
  private root = document.getElementById("settings-panel") as HTMLDivElement;
  private card = document.getElementById("settings-card") as HTMLDivElement;
  private onClose: () => void = () => {};

  constructor(private settings: Settings, private running: Quality, private apply: () => void) {
    window.addEventListener("keydown", (e) => { if (e.code === "Escape" && this.isOpen) this.close(); });
  }

  get isOpen() { return !this.root.hidden; }

  open(onClose: () => void) {
    this.onClose = onClose;
    this.render();
    this.root.hidden = false;
    this.card.querySelector<HTMLElement>("input, button")?.focus();
  }

  close() {
    this.root.hidden = true;
    this.onClose();
  }

  private changed() {
    saveSettings(this.settings);
    this.apply();
  }

  private render() {
    const s = this.settings;
    const heading = document.createElement("h2");
    heading.textContent = "Settings";

    const slider = (label: string, key: Numeric, min: number, max: number, step: number, show: (v: number) => string) => {
      const row = document.createElement("label"), name = document.createElement("span"), input = document.createElement("input"), out = document.createElement("output");
      row.className = "setting";
      name.textContent = label;
      Object.assign(input, { type: "range", min: String(min), max: String(max), step: String(step), value: String(s[key]) });
      const paint = () => { out.textContent = show(s[key]); input.style.setProperty("--at", `${((s[key] - min) / (max - min)) * 100}%`); };
      input.addEventListener("input", () => { s[key] = Number(input.value); paint(); this.changed(); });
      paint();
      row.append(name, input, out);
      return row;
    };
    const choice = <T extends string>(label: string, options: Array<[T, string]>, get: () => T, set: (v: T) => void) => {
      const row = document.createElement("div"), name = document.createElement("span"), group = document.createElement("div");
      row.className = "setting";
      name.textContent = label;
      group.className = "segments";
      group.setAttribute("role", "radiogroup");
      group.setAttribute("aria-label", label);
      for (const [value, text] of options) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = text;
        b.setAttribute("role", "radio");
        b.setAttribute("aria-checked", String(get() === value));
        b.addEventListener("click", () => {
          set(value);
          for (const other of group.children) other.setAttribute("aria-checked", String(other === b));
          this.changed();
        });
        group.append(b);
      }
      row.append(name, group);
      return row;
    };
    const toggle = (label: string, key: "invertY" | "damageNumbers") =>
      choice<"on" | "off">(label, [["on", "On"], ["off", "Off"]], () => (s[key] ? "on" : "off"), (v) => { s[key] = v === "on"; });
    const section = (title: string, ...rows: HTMLElement[]) => {
      const el = document.createElement("section"), h = document.createElement("h3");
      h.textContent = title;
      el.append(h, ...rows);
      return el;
    };
    const percent = (v: number) => `${Math.round(v * 100)}`;

    const reload = document.createElement("button");
    reload.className = "secondary reload";
    reload.textContent = "Reload to change detail";
    const needsReload = () => { reload.hidden = s.quality === this.running; };
    reload.addEventListener("click", () => {
      const url = new URL(location.href);
      url.searchParams.delete("quality"); // an address with ?quality= would win over this choice
      location.replace(url);
    });
    needsReload();

    const done = document.createElement("button"), reset = document.createElement("button"), actions = document.createElement("div");
    done.className = "primary";
    done.textContent = "Done";
    done.addEventListener("click", () => this.close());
    reset.className = "secondary";
    reset.textContent = "Restore defaults";
    reset.addEventListener("click", () => { Object.assign(s, DEFAULTS); this.changed(); this.render(); });
    actions.className = "actions";
    actions.append(reset, done);

    this.card.replaceChildren(
      heading,
      section("Sound",
        slider("Overall", "master", 0, 1, 0.05, percent), slider("Music", "music", 0, 1, 0.05, percent),
        slider("Effects", "effects", 0, 1, 0.05, percent), slider("Wind and sea", "ambience", 0, 1, 0.05, percent)),
      section("Picture",
        choice("Detail", QUALITY, () => s.quality, (v) => { s.quality = v; needsReload(); }), reload,
        choice("Time of day", TIMES, () => s.time, (v) => { s.time = v; }),
        slider("Field of view", "fov", 45, 80, 1, (v) => `${v}°`), slider("Camera shake", "shake", 0, 1, 0.1, percent),
        choice("Impact frames", IMPACTS, () => s.impact, (v) => { s.impact = v; }),
        toggle("Damage numbers", "damageNumbers")),
      section("Mouse",
        slider("Sensitivity", "sensitivity", 0.2, 3, 0.1, (v) => v.toFixed(1)), toggle("Invert up and down", "invertY")),
      actions,
    );
  }
}
