import type { Scene } from "@babylonjs/core/scene.js";
import type { DirectionalLight } from "@babylonjs/core/Lights/directionalLight.js";
import type { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight.js";
import { Color3 } from "@babylonjs/core/Maths/math.color.js";
import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";

export type TimeSetting = "live" | "morning" | "noon" | "golden" | "night";
export const TIME_SETTINGS: Record<Exclude<TimeSetting, "live">, number> = { morning: 8.2, noon: 12.6, golden: 17.6, night: 23 };

/** One full day and night, in real minutes. Everyone in the world shares the same clock. */
const CYCLE_MINUTES = 32;
/** Night is short: this share of the cycle covers 19:30–5:30. */
const NIGHT_SHARE = 0.24;
const DAY_START = 5.5, DAY_HOURS = 14;

interface Palette {
  zenith: string; horizon: string; glow: string;
  sun: string; sunPower: number;
  sky: string; ground: string; skyPower: number;
  cloudLit: string; cloudShade: string;
  deep: string; shallow: string;
  stars: number;
}

const NIGHT: Palette = {
  zenith: "#0c1a45", horizon: "#31548a", glow: "#7f9fe0", sun: "#a9c2ff", sunPower: 0.52, sky: "#8aa6ea", ground: "#46507c", skyPower: 0.66,
  cloudLit: "#6a86c4", cloudShade: "#22335f", deep: "#0a2a52", shallow: "#1f6f8f", stars: 1,
};
/** Colours of the day by hour; hours in between are blended. */
const HOURS: Array<[number, Palette]> = [
  [0, NIGHT],
  [4.8, NIGHT],
  [6.1, {
    zenith: "#4068b4", horizon: "#ffc49a", glow: "#ffa766", sun: "#ffbe8a", sunPower: 0.72, sky: "#cbbce6", ground: "#8a727c", skyPower: 0.78,
    cloudLit: "#ffd9bd", cloudShade: "#8a86b8", deep: "#1c4a78", shallow: "#4fa9ac", stars: 0.12,
  }],
  [8, {
    zenith: "#3a86e0", horizon: "#d3e9f2", glow: "#ffeccb", sun: "#ffedcf", sunPower: 0.86, sky: "#d6e6ff", ground: "#968d82", skyPower: 0.78,
    cloudLit: "#ffffff", cloudShade: "#a9bfdc", deep: "#0f5288", shallow: "#38bdb8", stars: 0,
  }],
  [12.5, {
    zenith: "#2a78da", horizon: "#c6e5f5", glow: "#fff6e0", sun: "#fff5e2", sunPower: 0.88, sky: "#d9e9ff", ground: "#989184", skyPower: 0.78,
    cloudLit: "#ffffff", cloudShade: "#a6bedd", deep: "#0c4f8a", shallow: "#35c2bd", stars: 0,
  }],
  [16.8, {
    zenith: "#4386d2", horizon: "#ffe2b4", glow: "#ffd48c", sun: "#ffd899", sunPower: 0.92, sky: "#d9d8f2", ground: "#a18672", skyPower: 0.76,
    cloudLit: "#fff0d4", cloudShade: "#a59fc4", deep: "#15507f", shallow: "#48b6ac", stars: 0,
  }],
  [18.5, {
    zenith: "#4a57a8", horizon: "#ffa570", glow: "#ff7f3f", sun: "#ffa261", sunPower: 0.86, sky: "#c2abdb", ground: "#8c6a78", skyPower: 0.78,
    cloudLit: "#ffbb8a", cloudShade: "#6f5c98", deep: "#28416f", shallow: "#5b97a0", stars: 0.1,
  }],
  [19.7, {
    zenith: "#212f70", horizon: "#8076b4", glow: "#c08bc0", sun: "#b9b4ff", sunPower: 0.46, sky: "#9a9fe0", ground: "#565484", skyPower: 0.7,
    cloudLit: "#9a8ec8", cloudShade: "#3d3f78", deep: "#15305e", shallow: "#35758f", stars: 0.6,
  }],
  [21, NIGHT],
  [24, NIGHT],
];
/** The Drowned Colossus waits under a green-black storm. */
const STORM: Palette = {
  zenith: "#16303f", horizon: "#54848a", glow: "#a8e0c8", sun: "#cfeee2", sunPower: 0.66, sky: "#9cc4c8", ground: "#4d6168", skyPower: 0.74,
  cloudLit: "#7fa6a6", cloudShade: "#1f3a45", deep: "#082f3c", shallow: "#1f7a7a", stars: 0,
};
/** Character creation: soft light from over the camera's shoulder. */
const STUDIO: Palette = { ...HOURS[3][1], sunPower: 0.84, sky: "#e4ecff", ground: "#a59c96", skyPower: 0.8 };

const c3 = (hex: string) => Color3.FromHexString(hex);
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * The world's clock and everything it colours: the sun and moon, sky, fog,
 * clouds and sea. Other renderers read the current colours from here.
 */
export class Daylight {
  /** Hour of the day, 0–24. */
  hour = 9;
  /** Toward the visible sun (or moon at night). */
  readonly sunDir = new Vector3(0.4, 0.62, 0.68).normalize();
  readonly zenith = new Color3(); readonly horizon = new Color3(); readonly glow = new Color3();
  readonly sunColor = new Color3(); readonly skyColor = new Color3(); readonly groundColor = new Color3();
  readonly cloudLit = new Color3(); readonly cloudShade = new Color3();
  readonly deep = new Color3(); readonly shallow = new Color3();
  stars = 0;
  /** 0 by day, 1 deep in the night. */
  night = 0;
  /** Cloud cover, 0–1. */
  cover = 0.5;
  mood: "world" | "storm" | "studio" = "world";
  setting: TimeSetting = "live";
  /** Lightning in the storm: brief extra light. */
  private flash = 0;
  private nextFlash = 4;
  onThunder: (() => void) | null = null;
  private first = true;
  /** A great power darkens the world while it gathers: how much is wanted, for how long, and how much there is. */
  private gloom = { want: 0, left: 0, now: 0 };
  private readonly gloomHue = new Color3(0.05, 0.07, 0.16);

  /** Dim the sky toward `hex` for `seconds`. `amount` 0–1. The strongest call wins. */
  dim(amount: number, hex: string, seconds: number) {
    if (amount < this.gloom.want && this.gloom.left > 0) { this.gloom.left = Math.max(this.gloom.left, seconds * 0.5); return; }
    this.gloom.want = amount; this.gloom.left = seconds;
    this.gloomHue.copyFrom(c3(hex));
  }
  clearDim() { this.gloom.left = 0; }

  constructor(private scene: Scene, private sun: DirectionalLight, private sky: HemisphericLight) {}

  private clockHour(): number {
    if (this.setting !== "live") return TIME_SETTINGS[this.setting];
    const p = (Date.now() / 60000 / CYCLE_MINUTES) % 1;
    const day = 1 - NIGHT_SHARE;
    return p < day ? DAY_START + (p / day) * DAY_HOURS : (DAY_START + DAY_HOURS + ((p - day) / NIGHT_SHARE) * (24 - DAY_HOURS)) % 24;
  }

  update(dt: number) {
    const target = this.clockHour();
    // Glide to a newly chosen hour instead of snapping.
    let d = target - this.hour;
    if (d > 12) d -= 24; else if (d < -12) d += 24;
    this.hour = this.first || Math.abs(d) < 0.02 ? target : (this.hour + d * (1 - Math.exp(-1.6 * dt)) + 24) % 24;
    this.first = false;

    const h = this.hour;
    let i = 0;
    while (i + 2 < HOURS.length && HOURS[i + 1][0] <= h) i++;
    const [h0, a] = HOURS[i], [h1, b] = HOURS[i + 1];
    const k = smooth(0, 1, (h - h0) / (h1 - h0));
    const fixed = this.mood === "storm" ? STORM : this.mood === "studio" ? STUDIO : null;
    const mix = (key: "zenith" | "horizon" | "glow" | "sun" | "sky" | "ground" | "cloudLit" | "cloudShade" | "deep" | "shallow", out: Color3) =>
      fixed ? out.copyFrom(c3(fixed[key])) : Color3.LerpToRef(c3(a[key]), c3(b[key]), k, out);
    mix("zenith", this.zenith); mix("horizon", this.horizon); mix("glow", this.glow);
    mix("sun", this.sunColor); mix("sky", this.skyColor); mix("ground", this.groundColor);
    mix("cloudLit", this.cloudLit); mix("cloudShade", this.cloudShade); mix("deep", this.deep); mix("shallow", this.shallow);
    const num = (key: "sunPower" | "skyPower" | "stars") => (fixed ? fixed[key] : a[key] + (b[key] - a[key]) * k);
    this.stars = num("stars");
    this.night = fixed ? 0 : smooth(19, 20.6, h) + (1 - smooth(4.6, 6, h));
    this.cover = this.mood === "storm" ? 0.86 : 0.47 + 0.09 * Math.sin(h * 0.9);

    // The sun rises behind First Harbour and sets over the World's Edge; the moon follows the same road.
    let power = num("sunPower");
    if (this.mood === "studio") this.sunDir.set(-0.55, 0.62, -0.75).normalize();
    else if (this.mood === "storm") this.sunDir.set(0.3, 0.75, 0.45).normalize();
    else {
      const isDay = h > 5.3 && h < 19.2;
      const p = isDay ? (h - 5.3) / 13.9 : (((h - 19.2) + 24) % 24) / 10.1;
      const angle = p * Math.PI;
      this.sunDir.set(0.42, Math.sin(angle) * 0.95 + 0.02, Math.cos(angle)).normalize();
      power *= smooth(0, 0.09, Math.sin(angle)); // fade through the handover between sun and moon
    }

    if (this.mood === "storm") {
      this.nextFlash -= dt;
      if (this.nextFlash <= 0) { this.flash = 1; this.nextFlash = 5 + Math.random() * 9; this.onThunder?.(); }
    }
    this.flash = Math.max(0, this.flash - dt * 3.2);
    const flash = this.flash * (0.6 + 0.4 * Math.sin(this.flash * 40));

    // Slow in and out: a change of light, never a flash.
    this.gloom.left -= dt;
    this.gloom.now += ((this.gloom.left > 0 ? this.gloom.want : 0) - this.gloom.now) * (1 - Math.exp(-(this.gloom.left > 0 ? 6 : 2.2) * dt));
    const g = this.gloom.now < 0.004 ? 0 : this.gloom.now;
    if (g) {
      const toward = (c: Color3, k: number) => Color3.LerpToRef(c, this.gloomHue, g * k, c);
      toward(this.zenith, 0.92); toward(this.horizon, 0.8); toward(this.glow, 0.7); toward(this.cloudLit, 0.7); toward(this.cloudShade, 0.9);
      toward(this.deep, 0.7); toward(this.shallow, 0.6);
      this.stars = Math.max(this.stars, g * 0.5);
      power *= 1 - g * 0.6;
    }

    // Keep the shadow-casting light from grazing the ground, where shadows would stretch forever.
    const low = Math.max(0.3, this.sunDir.y);
    this.sun.direction.set(-this.sunDir.x, -low, -this.sunDir.z).normalize();
    this.sun.diffuse.copyFrom(this.sunColor);
    this.sun.intensity = power + flash * 0.7;
    this.sky.diffuse.copyFrom(this.skyColor);
    this.sky.groundColor.copyFrom(this.groundColor);
    this.sky.intensity = num("skyPower") * (1 - g * 0.42) + flash * 0.5;
    if (flash > 0) Color3.LerpToRef(this.horizon, Color3.White(), flash * 0.45, this.horizon);
    this.scene.fogColor.copyFrom(this.horizon);
    this.scene.clearColor.set(this.horizon.r, this.horizon.g, this.horizon.b, 1);
  }
}
