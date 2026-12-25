import type { TimeSetting } from "./render/daylight.ts";
import type { ImpactStyle } from "./render/impact.ts";

export type Quality = "low" | "medium" | "high";

/** Player preferences, remembered in this browser. */
export interface Settings {
  quality: Quality;
  master: number; music: number; effects: number; ambience: number;
  /** Multiplies mouse movement. */
  sensitivity: number;
  invertY: boolean;
  /** Degrees, vertical. */
  fov: number;
  shake: number;
  /** Inked frames when power moves land: full, no flashing, or none. */
  impact: ImpactStyle;
  damageNumbers: boolean;
  time: TimeSetting;
}

export const DEFAULTS: Settings = {
  quality: "medium", master: 0.8, music: 0.6, effects: 0.85, ambience: 0.7,
  sensitivity: 1, invertY: false, fov: 57, shake: 1,
  // Someone who asks their system for less motion shouldn't be flashed at.
  impact: matchMedia("(prefers-reduced-motion: reduce)").matches ? "soft" : "full", damageNumbers: true, time: "live",
};
const KEY = "we.settings";

export function loadSettings(): Settings {
  const s = { ...DEFAULTS };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Record<keyof Settings, unknown>>;
    // Take only what still has the right shape, so an old or edited save can't break the game.
    for (const k of Object.keys(DEFAULTS) as Array<keyof Settings>) {
      if (typeof saved[k] === typeof DEFAULTS[k]) (s as unknown as Record<string, unknown>)[k] = saved[k];
    }
  } catch { /* private mode, or not JSON */ }
  const clamp = (v: number, lo: number, hi: number, or: number) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : or);
  for (const k of ["master", "music", "effects", "ambience", "shake"] as const) s[k] = clamp(s[k], 0, 1, DEFAULTS[k]);
  s.sensitivity = clamp(s.sensitivity, 0.2, 3, 1);
  s.fov = clamp(s.fov, 45, 80, DEFAULTS.fov);
  if (!["low", "medium", "high"].includes(s.quality)) s.quality = DEFAULTS.quality;
  if (!["full", "soft", "off"].includes(s.impact)) s.impact = DEFAULTS.impact;
  if (!["live", "morning", "noon", "golden", "night"].includes(s.time)) s.time = "live";
  return s;
}

export function saveSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ }
}
